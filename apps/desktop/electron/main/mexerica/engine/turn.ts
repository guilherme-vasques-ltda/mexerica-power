import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { startCompatibleProviderBridge } from '../compatible-provider-bridge.ts'
import { watchWorker } from '../resource-monitor/worker.ts'

import { engineVersion } from './inventory.ts'
import { expectedSettings } from './policy.ts'

import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { UsageEvent } from '../resource-monitor/worker.ts'
import type { ManagedGrant } from './managed.ts'
import type { NativeMessage } from './native-transcript.ts'
import type { PlanLedger, SealedPlanTurn } from './plan-turn.ts'
import type { AttachmentIntent } from './responses-attachment-host.ts'
import type { ResponsesHistory } from './responses-history.ts'
import type { ModelCallUsage } from './responses-turn-usage.ts'

export type EngineTool = {
  name: string
  description: string
  parameters: Record<string, unknown>
  run: (args: unknown, signal: AbortSignal, plan?: SealedPlanTurn) => Promise<string>
}

export type Turn = {
  conversation: string
  model?: string
  revision?: string
  tools?: readonly EngineTool[]
  planLedger?: PlanLedger
  preparePlan?: (
    signal: AbortSignal,
  ) => Promise<Required<Pick<Turn, 'tools' | 'planLedger' | 'systemPrompt'>> | undefined>
  systemPrompt?: string
  prompt: string
  text: (part: string) => void
  history?: readonly NativeMessage[]
  postedText?: () => readonly string[]
  onModelCall?: (call: ModelCallUsage) => void
  signal?: AbortSignal
  monitorStop?: () => void
  grant?: ManagedGrant
  attachments?: AttachmentIntent
  access?: {
    team: string
    chat: string
    instanceId: string
    sessionEpoch?: string
    token: () => string
    cancel: () => void
  }
}

type Launch = {
  home: string
  bytes: Buffer
  signal: AbortSignal
  monitorAccount?: AbortSignal
  protocol: ProviderProtocol
  model: string
  history?: unknown[]
  responses?: Pick<ResponsesHistory, 'key' | 'checkpoint'>
  claimToolCall?: (callId: string) => boolean
  responsesInput?: (body: Record<string, unknown>) => void
  tools: readonly EngineTool[]
  check: () => void
  key: () => Promise<string | null>
}

type Reply = { history: unknown[]; tokens: number; checkpoint?: unknown; operations?: unknown[] }
type WorkerEvent =
  | { kind: 'ready'; executable: string; version: string; home: string }
  | { kind: 'settings'; settings: unknown }
  | { kind: 'text'; text: string }
  | { kind: 'modelCallUsage'; call: ModelCallUsage }
  | { kind: 'tool'; name: string; args: unknown; id?: string; hasFollowers?: boolean }
  | { kind: 'planBoundary'; name: string; started: boolean }
  | UsageEvent
  | ({ kind: 'done' } & Reply)
  | { kind: 'error' }

const IDLE_TIMEOUT_MS = 300_000
const failed = () => new Error('The AI could not complete this request.')

function startWorker({ home }: Launch) {
  return spawn(process.execPath, ['--input-type=module', '-'], {
    cwd: home,
    env: {
      ...(process.platform === 'win32' && { SystemRoot: process.env.SystemRoot }),
      ELECTRON_RUN_AS_NODE: '1',
      HOME: home,
      USERPROFILE: home,
      TMPDIR: home,
      TEMP: home,
      TMP: home,
      XDG_DATA_HOME: path.join(home, 'data'),
      XDG_CONFIG_HOME: path.join(home, 'config'),
      XDG_CACHE_HOME: path.join(home, 'cache'),
      XDG_STATE_HOME: path.join(home, 'state'),
    },
    stdio: ['pipe', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  })
}

type Bridge = Awaited<ReturnType<typeof startCompatibleProviderBridge>>

/** Use the exact verified bytes. A probe stops after inspecting the initialized agent. */
function worker(launch: Launch, bridge: Bridge, turn?: Turn): Promise<Reply> {
  const { home, signal, tools, check, model, protocol, monitorAccount } = launch
  const { origin } = bridge
  const expected = expectedSettings(origin, protocol, model, tools)
  const plan = turn?.planLedger
  check()
  const child = startWorker(launch)
  let stage: 'ready' | 'settings' | 'active' | 'closed' = 'ready'
  let monitor: ReturnType<typeof watchWorker>
  let abort: () => void
  let timer: ReturnType<typeof setTimeout>
  const result = new Promise<Reply>((resolve, reject) => {
    const fail = () => {
      stage = 'closed'
      reject(failed())
    }

    const activity = () => {
      clearTimeout(timer)
      timer = setTimeout(fail, IDLE_TIMEOUT_MS)
    }

    const receive = (message: WorkerEvent, request: Turn) => {
      switch (message.kind) {
        case 'text':
          if (typeof message.text !== 'string') return fail()
          request.text(message.text)
          break
        case 'modelCallUsage':
          if (protocol === 'openai-responses') request.onModelCall?.(message.call)
          break
        case 'planBoundary':
          if (!plan || typeof message.name !== 'string' || typeof message.started !== 'boolean')
            return fail()
          plan.boundary(message.name, message.started)
          break
        case 'tool': {
          check()
          const tool = tools.find(({ name }) => name === message.name)
          if (!tool) return fail()
          if (
            protocol === 'openai-responses' &&
            (typeof message.id !== 'string' ||
              !/^[A-Za-z0-9_-]{1,64}$/u.test(message.id) ||
              !launch.claimToolCall?.(message.id))
          )
            return fail()
          plan?.executing(tool.name)
          void tool
            .run(
              message.args,
              signal,
              tool.name === 'plugin_propose'
                ? plan?.close(message.hasFollowers !== false)
                : undefined,
            )
            .then((value) => {
              check()
              if (stage !== 'active' || !child.connected) return
              activity()
              child.send({ name: tool.name, result: value })
            })
            .catch(fail)
          break
        }
        case 'done':
          check()
          if (
            !Array.isArray(message.history) ||
            !Number.isSafeInteger(message.tokens) ||
            message.tokens < 0
          )
            return fail()
          if (protocol === 'openai-responses' && !Array.isArray(message.operations)) return fail()
          stage = 'closed'
          resolve(message)
          break
        case 'ready':
        case 'settings':
        case 'resourceUsage':
        case 'error':
          fail()
      }
    }

    timer = setTimeout(fail, 15000)
    abort = () => reject(new DOMException('Turn cancelled', 'AbortError'))
    signal.addEventListener('abort', abort, { once: true })
    child.once('error', fail)
    child.once('exit', fail)
    if (!child.stdin) return fail()
    child.stdin.on('error', fail)
    child.on('message', (message: WorkerEvent) => {
      try {
        signal.throwIfAborted()
        if (stage === 'ready') {
          if (
            message.kind !== 'ready' ||
            message.version !== engineVersion ||
            realpathSync(message.executable) !== realpathSync(process.execPath) ||
            realpathSync(message.home) !== realpathSync(home)
          )
            return fail()
          check()
          stage = 'settings'
          child.send({
            origin,
            protocol,
            model,
            ...(plan ? { planTurn: 1 } : {}),
            tools: tools.map(({ name, description, parameters }) => ({
              name,
              description,
              parameters,
            })),
          })

          return
        }
        if (stage === 'settings') {
          if (message.kind !== 'settings' || !isDeepStrictEqual(message.settings, expected))
            return fail()
          check()
          clearTimeout(timer)
          if (!turn) {
            stage = 'closed'
            return resolve({ history: [], tokens: 0 })
          }
          stage = 'active'
          if (monitorAccount && turn.access && turn.monitorStop)
            monitor = watchWorker(
              child,
              { account: monitorAccount, team: turn.access.team, chat: turn.access.chat, signal },
              turn.monitorStop,
            )
          activity()
          child.send({
            ticket: bridge.localSession(),
            prompt: turn.prompt,
            systemPrompt: turn.systemPrompt,
            history: launch.history,
            responses: launch.responses,
          })

          return
        }
        if (stage !== 'active' || !turn) return fail()
        if (message.kind === 'resourceUsage') {
          monitor?.receive(message)

          return
        }
        activity()
        receive(message, turn)
      } catch {
        fail()
      }
    })
    child.stdin.end(launch.bytes)
  })
  return result.finally(() => {
    monitor?.close()
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    if (child.exitCode === null && child.signalCode === null) child.kill()
  })
}

export async function runTurn(launch: Launch, baseUrl: string, turn?: Turn) {
  const bridge = await startCompatibleProviderBridge({
    protocol: launch.protocol,
    baseUrl,
    models: [launch.model],
    key: launch.key,
    responsesInput: launch.responsesInput,
    onModelCall: turn?.onModelCall,
  })

  try {
    return await worker(launch, bridge, turn)
  } finally {
    bridge.close()
  }
}

export async function inspectWorker(
  { home, bytes, check, tools }: Pick<Launch, 'home' | 'bytes' | 'check' | 'tools'>,
  { model, protocol, baseUrl }: { model: string; protocol: ProviderProtocol; baseUrl: string },
) {
  await runTurn(
    {
      protocol,
      model,
      home,
      bytes,
      check,
      tools,
      signal: AbortSignal.timeout(15000),
      key: () => Promise.resolve(null),
    },
    baseUrl,
  )
  check()
}
