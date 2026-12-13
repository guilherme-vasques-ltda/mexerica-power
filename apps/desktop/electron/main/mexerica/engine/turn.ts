import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { startCompatibleProviderBridge } from '../compatible-provider-bridge.ts'

import { relayBoxWorker, startBoxBridge } from './box-bridge.ts'
import { boxConfinementFile } from './box-confinement.ts'
import { boxWorkerEntry, boxWorkerPreload } from './box-worker.ts'
import { engineVersion } from './inventory.ts'
import { expectedSettings } from './policy.ts'

import type { BoxTransport } from './box-bridge.ts'
import type { ManagedGrant } from './managed.ts'
import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'

export type EngineTool = {
  name: string
  description: string
  parameters: Record<string, unknown>
  run: (args: unknown, signal: AbortSignal) => Promise<string>
}

export type Turn = {
  workspaceHash?: string
  conversation: string
  revision?: string
  tools?: readonly EngineTool[]
  systemPrompt?: string
  prompt: string
  text: (part: string) => void
  signal?: AbortSignal
  grant?: ManagedGrant
  access?: {
    team: string
    chat: string
    instanceId: string
    token: () => string
    cancel: () => void
  }
}

type Launch = {
  home: string
  bytes: Buffer
  signal: AbortSignal
  protocol: CompatibleProtocol
  model: string
  history?: unknown[]
  box?: BoxTransport
  tools: readonly EngineTool[]
  check: () => void
  key: () => Promise<string | null>
}

type Reply = { history: unknown[]; tokens: number }
type WorkerEvent =
  | { kind: 'box-proof'; version: number }
  | { kind: 'ready'; executable: string; version: string; home: string }
  | { kind: 'settings'; settings: unknown }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; name: string; args: unknown }
  | ({ kind: 'done' } & Reply)
  | { kind: 'error' }

const IDLE_TIMEOUT_MS = 300_000
const failed = () => new Error('Mexerica Engine could not complete this request.')

function startWorker({ home, box }: Launch) {
  const args = box
    ? ['--import', boxWorkerPreload, '--input-type=module', '--eval', boxWorkerEntry]
    : ['--input-type=module', '-']

  return spawn(process.execPath, args, {
    cwd: home,
    env: {
      ...(process.platform === 'win32' && { SystemRoot: process.env.SystemRoot }),
      ...(box && {
        LD_PRELOAD: boxConfinementFile,
        MEXERICA_BOX_PI_BOOTSTRAP: '1',
        UV_USE_IO_URING: '0',
      }),
      ELECTRON_RUN_AS_NODE: '1',
      PI_OFFLINE: '1',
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
    stdio: box ? ['pipe', 'ignore', 'ignore', 'ipc', 'pipe'] : ['pipe', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  })
}

type Bridge = Awaited<ReturnType<typeof startCompatibleProviderBridge | typeof startBoxBridge>>

/** Use the exact verified bytes. A probe stops after inspecting the initialized agent. */
function worker(launch: Launch, bridge: Bridge, turn?: Turn): Promise<Reply> {
  const { home, signal, tools, check, model, protocol } = launch
  const { origin } = bridge
  const expected = expectedSettings(origin, protocol, model, tools, turn?.workspaceHash)

  signal.throwIfAborted()
  check()
  const child = startWorker(launch)
  let closeRelay: (() => void) | undefined
  let stage: 'proof' | 'ready' | 'settings' | 'active' | 'closed' = launch.box ? 'proof' : 'ready'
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
          if (!request.workspaceHash) request.text(message.text)
          break
        case 'tool': {
          check()
          const tool = tools.find(({ name }) => name === message.name)

          if (!tool) return fail()
          void tool
            .run(message.args, signal)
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
          stage = 'closed'
          resolve(message)
          break
        case 'box-proof':
        case 'ready':
        case 'settings':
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
        if (stage === 'proof') {
          if (message.kind !== 'box-proof' || message.version !== 1 || !('worker' in bridge))
            return fail()
          check()
          closeRelay = relayBoxWorker(child.stdio[4], bridge.worker)
          stage = 'ready'
          child.stdin?.end(launch.bytes)

          return
        }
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
            workspaceHash: turn?.workspaceHash,
            protocol,
            model,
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
          activity()
          child.send({
            ticket: bridge.localSession(),
            prompt: turn.prompt,
            systemPrompt: turn.systemPrompt,
            history: launch.history,
          })

          return
        }
        if (stage !== 'active' || !turn) return fail()
        activity()
        receive(message, turn)
      } catch {
        fail()
      }
    })
    if (!launch.box) child.stdin.end(launch.bytes)
  })

  return result.finally(() => {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    child.kill(launch.box ? 'SIGKILL' : undefined)
    closeRelay?.()
  })
}

export async function runTurn(launch: Launch, baseUrl: string, turn?: Turn) {
  const connection = {
    protocol: launch.protocol,
    baseUrl,
    models: [launch.model],
    key: launch.key,
  }
  const bridge = await (launch.box
    ? startBoxBridge(connection, launch.box)
    : startCompatibleProviderBridge(connection))

  try {
    return await worker(launch, bridge, turn)
  } finally {
    bridge.close()
  }
}

export async function inspectWorker(
  { home, bytes, check, tools, box }: Pick<Launch, 'home' | 'bytes' | 'check' | 'tools' | 'box'>,
  { model, protocol, baseUrl }: { model: string; protocol: CompatibleProtocol; baseUrl: string },
) {
  await runTurn(
    {
      protocol,
      model,
      home,
      bytes,
      check,
      tools,
      box,
      signal: AbortSignal.timeout(15000),
      key: () => Promise.resolve(null),
    },
    baseUrl,
  )
  check()
}
