// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { mongoStore } from '@/mexerica/plugins/store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import {
  isActionIntent,
  isActionResultFor,
  isCuaGateResult,
  isBrowserStartOrigin,
  isPreparedBrowser,
} from '../../../../../packages/skyberga/src/v1.3.ts'
import type {
  ActionIntent,
  ActionResult,
  BrowserBinding,
  SkybergaErrorCode,
  SkybergaGrant,
} from '../../../../../packages/skyberga/src/v1.3.ts'
import { sameOwner } from './session-grant'
import type { SessionOwner } from './session-grant'

export const skybergaTools = {
  skyberga_show: {
    description: 'Resolve and highlight a target on the admitted surface.',
    actions: ['show'],
  },
  skyberga_act: {
    description:
      'Prepare and verify one approved native action. completed means the result was seen on the screen. After an uncertain result, read the window again and decide from what it shows; never send the same action again without looking.',
    actions: ['click', 'type_text', 'scroll'],
  },
  skyberga_browser: {
    description:
      'Start with browser_navigate and args.url (HTTPS origin plus /), omitting target and browser. After approval, use the returned binding for that isolated tab only.',
    actions: ['get_browser_state', 'browser_click', 'browser_type', 'browser_navigate'],
  },
} as const
type Name = keyof typeof skybergaTools
const turn = (value: string) => /^[a-zA-Z0-9._:-]{1,128}$/.test(value)

// Only the selected device can supply the initial PID, window and tab.
export async function prepareBrowser(
  link: { request: (op: string, fields?: Record<string, unknown>) => Promise<unknown> },
  grant: SkybergaGrant,
  args: Record<string, unknown>,
  mark: () => Promise<void>,
) {
  const page = args.args

  if (
    grant.mode === 'show' ||
    Object.keys(args).length !== 2 ||
    !page ||
    typeof page !== 'object' ||
    Object.keys(page).length !== 1 ||
    !Object.hasOwn(page, 'url')
  )
    return null
  const url: unknown = Reflect.get(page, 'url')

  if (typeof url !== 'string' || !url.endsWith('/')) return null
  const origin = url.slice(0, -1)

  if (!isBrowserStartOrigin(origin)) return null
  await mark()
  const bound = await link.request('prepareBrowser', { grant, origin })

  return isPreparedBrowser(bound) && bound.browser.origin === origin ? bound : null
}

export async function markSkybergaRead(ctx: PreviewToolContext, turnId: string) {
  const { teamId, userId, sessionId, conversationOwnerUserId } = ctx

  if (
    !config.byos.linear.encryptionKey ||
    !turn(turnId) ||
    turnId !== ctx.turnKey ||
    (conversationOwnerUserId && conversationOwnerUserId !== userId)
  )
    throw new Error('Skyberga read guard unavailable')
  await mongoStore.markRead({ teamId, userId }, turnId, [sessionId])
}

type Options = {
  enabled?: () => boolean
  policy: (owner: SessionOwner, request: unknown) => Promise<unknown>
  authorize: (owner: SessionOwner, intent: ActionIntent) => boolean | Promise<boolean>
  /** Validate the exact target/tab/origin and authenticated-profile consent on the live link. */
  browserAllowed: (owner: SessionOwner, browser: BrowserBinding) => boolean | Promise<boolean>
  run: (
    owner: SessionOwner,
    intent: ActionIntent,
    turnId: string,
    signal: AbortSignal,
  ) => Promise<unknown>
  /** Uses the same turn identity as local_exec. Record before relaying, including uncertain reads. */
  markSurfaceRead: (intent: ActionIntent, turnId: string) => void | Promise<void>
}

export function createSkybergaTools(options: Options) {
  const enabled = options.enabled ?? (() => config.mexericaSkyberga.enabled)

  return async (
    owner: SessionOwner,
    name: string,
    value: unknown,
    turnId: string,
    signal: AbortSignal,
  ): Promise<ActionResult | { error: SkybergaErrorCode }> => {
    if (!enabled() || !Object.hasOwn(skybergaTools, name)) return { error: 'policy_denied' }
    if (!isActionIntent(value) || !turn(turnId)) return { error: 'invalid_command' }
    const intent = structuredClone(value)
    const actions: readonly ActionIntent['action'][] = skybergaTools[name as Name].actions

    if (!actions.includes(intent.action) || !sameOwner(owner, intent.grant))
      return { error: 'policy_denied' }

    let relayed = false
    const scope = {
      sessionId: intent.grant.sessionId,
      generation: intent.grant.generation,
      requestId: intent.requestId,
      action: intent.action,
    }
    const lost = (): ActionResult => ({
      ...scope,
      status: signal.aborted ? 'cancelled' : 'failed',
      verification: 'unknown',
      uncertainExecution: true,
      error: signal.aborted ? 'cancelled' : 'comm_error',
    })
    const authorized = async (browser = intent.browser) =>
      enabled() &&
      !signal.aborted &&
      (await options.authorize(owner, intent)) &&
      (!browser || (await options.browserAllowed(owner, browser))) &&
      enabled() &&
      !signal.aborted

    try {
      if (!(await authorized())) return { error: signal.aborted ? 'cancelled' : 'policy_denied' }
      const gate = await options.policy(owner, { route: 'action', grant: intent.grant, intent })

      if (!isCuaGateResult(gate)) return { error: 'comm_error' }
      if (gate.kind !== 'allowed') return { error: gate.kind }
      await options.markSurfaceRead(intent, turnId)
      if (!(await authorized())) return { error: signal.aborted ? 'cancelled' : 'policy_denied' }
      relayed = true
      const result = await options.run(owner, intent, turnId, signal)

      if (!isActionResultFor(intent, result)) return lost()
      if (result.verification === 'not_dispatched') return result

      const expected =
        result.status === 'completed' && intent.action === 'browser_navigate'
          ? { ...intent.browser, url: intent.args.url }
          : intent.browser

      return (await authorized(expected)) ? result : lost()
    } catch {
      return relayed ? lost() : { error: signal.aborted ? 'cancelled' : 'comm_error' }
    }
  }
}
