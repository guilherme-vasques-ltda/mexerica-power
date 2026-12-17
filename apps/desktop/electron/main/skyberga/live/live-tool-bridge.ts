// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { isActionIntent, routeLiveTool } from '../../../../../../packages/skyberga/src/v1.4.ts'
import {
  routeLiveToolV15,
  validateInkRequest,
} from '../../../../../../packages/skyberga/src/v1.5.ts'
import type {
  ActionIntent,
  LiveSnapshot,
  LiveToolBridge,
  OverlayTarget,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type {
  LiveToolV15,
  NormalizedInkRequest,
} from '../../../../../../packages/skyberga/src/v1.5.ts'
import { sameGrant } from '../../mexerica/skyberga/safety-gate.ts'
import { fields } from '../../mexerica/skyberga/settings-wire.ts'
import { readTool } from './live-tools-schema.ts'
import type { ToolCall } from './live-transport.ts'

type Context = {
  grant: SkybergaGrant
  allowAct: boolean
  target: OverlayTarget
}
type Options = {
  context: (grant: SkybergaGrant) => Context | null
  submit: (intent: ActionIntent, turnId: string) => Promise<boolean>
  negotiatedVersion?: string
  submitInk?: (
    request: NormalizedInkRequest,
    grant: SkybergaGrant,
    turnId: string,
  ) => Promise<boolean>
}
type LiveCall = Omit<ToolCall, 'tool'> & { tool: LiveToolV15 }

// The provider proposes a semantic selector. Main supplies the window, geometry and grant.
export function createLiveToolBridge(options: Options) {
  let stream: AbortSignal | undefined
  const seen = new Set<string>()

  return async (
    snapshot: LiveSnapshot,
    grant: SkybergaGrant,
    call: LiveCall,
    signal: AbortSignal,
  ) => {
    if (stream !== signal) {
      stream = signal
      seen.clear()
    }
    const input = call.input
    const config = snapshot.config

    if (!config || signal.aborted || seen.has(call.id) || seen.size >= 256) return false

    if (call.tool === 'draw') {
      if (!options.submitInk) return false
      const validated = validateInkRequest(input)

      if (!validated.ok) return false
      const fresh = options.context(grant)

      if (!fresh) return false
      const inputRef = randomUUID()
      const route = routeLiveToolV15(
        snapshot,
        {
          sessionId: grant.sessionId,
          generation: grant.generation,
          provider: config.provider,
          credentialSource: config.credentialSource,
          requestId: call.id,
          tool: 'draw',
          inputRef,
        },
        {
          currentGrant: fresh.grant,
          streamGrant: grant,
          allowAct: fresh.allowAct,
          consent: true,
          capture: {
            systemForbidden: false,
            userForbidden: false,
            secureInput: false,
            tapActive: true,
          },
        },
        options.negotiatedVersion ?? '1.4',
      )

      if (!route || route.policy !== 'read_only') return false
      seen.add(call.id)
      const local = options.context(grant)

      if (!local || !sameGrant(local.grant, grant) || signal.aborted) return false

      return options.submitInk(validated.request, local.grant, inputRef)
    }

    if (
      !fields(input, ['label', 'role']) ||
      typeof input.role !== 'string' ||
      !/^AX[A-Za-z]{1,60}$/.test(input.role) ||
      typeof input.label !== 'string' ||
      input.label.trim().length === 0 ||
      input.label.length > 120 ||
      Array.from(input.label).some((char) => char.charCodeAt(0) < 32)
    )
      return false
    const selector = { role: input.role, redactedLabel: input.label }
    const fresh = options.context(grant)

    if (!fresh) return false
    const inputRef = randomUUID()
    const route = routeLiveTool(
      snapshot,
      {
        sessionId: grant.sessionId,
        generation: grant.generation,
        provider: config.provider,
        credentialSource: config.credentialSource,
        requestId: call.id,
        tool: call.tool,
        inputRef,
      },
      {
        currentGrant: fresh.grant,
        streamGrant: grant,
        allowAct: fresh.allowAct,
        consent: true,
        capture: {
          systemForbidden: false,
          userForbidden: false,
          secureInput: false,
          tapActive: true,
        },
      },
    )

    if (!route) return false
    seen.add(call.id)
    let accepted = false
    let used = false
    const bridge: LiveToolBridge = {
      async submitToSessionController(routed) {
        if (used || signal.aborted || routed.request.inputRef !== inputRef) return
        used = true
        const local = options.context(grant)
        const read = readTool(routed.request.tool)

        if (
          !local ||
          !sameGrant(local.grant, grant) ||
          (read
            ? routed.policy !== 'read_only'
            : !local.allowAct ||
              local.grant.mode !== routed.request.tool ||
              routed.policy !== 'approval_required')
        )
          return
        const intent = {
          grant: local.grant,
          requestId: randomUUID(),
          browser: null,
          action: read ? 'show' : 'click',
          args: read ? {} : { button: 'left' },
          target: { ...local.target, semantic: { ...local.target.semantic, ...selector } },
        }

        // All native writes in SessionController enter its one-use approval flow.
        if (isActionIntent(intent) && !signal.aborted)
          accepted = await options.submit(intent, inputRef)
      },
    }

    await bridge.submitToSessionController(route)

    return accepted
  }
}
