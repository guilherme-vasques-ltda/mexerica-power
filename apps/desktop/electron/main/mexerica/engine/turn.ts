import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import path from 'node:path'

import { startCompatibleProviderBridge } from '../compatible-provider-bridge.ts'

import { engineVersion } from './inventory.ts'

import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'

export type EngineTool = {
  name: string
  description: string
  parameters: Record<string, unknown>
  run: (args: unknown, signal: AbortSignal) => Promise<string>
}

export type Turn = {
  conversation: string
  prompt: string
  text: (part: string) => void
  signal?: AbortSignal
}

type Launch = {
  home: string
  bytes: Buffer
  signal: AbortSignal
  protocol: CompatibleProtocol
  model: string
  history?: unknown[]
  tools: readonly EngineTool[]
  check: () => void
  key: () => Promise<string | null>
}

type Reply = { history: unknown[]; tokens: number }
type WorkerEvent =
  | { kind: 'ready'; executable: string; version: string; home: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; name: string; args: unknown }
  | ({ kind: 'done' } & Reply)
  | { kind: 'error' }

const failed = () => new Error('Mexerica Engine could not complete this request.')

/** Pipe the exact verified bytes to the app's interpreter. Never reopen a path in the child. */
function worker(launch: Launch, turn: Turn, origin: string, ticket: string): Promise<Reply> {
  const { home, signal, tools, check } = launch

  check()
  const child = spawn(process.execPath, ['--input-type=module', '-'], {
    cwd: home,
    env: {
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

  let abort: () => void
  const result = new Promise<Reply>((resolve, reject) => {
    const fail = () => reject(failed())

    abort = () => reject(new DOMException('Turn cancelled', 'AbortError'))
    signal.addEventListener('abort', abort, { once: true })
    child.once('error', fail)
    child.once('exit', fail)
    if (!child.stdin) return fail()
    child.stdin.on('error', fail)
    child.on('message', (message: WorkerEvent) => {
      try {
        signal.throwIfAborted()
        switch (message.kind) {
          case 'ready': {
            if (
              message.version !== engineVersion ||
              realpathSync(message.executable) !== realpathSync(process.execPath) ||
              realpathSync(message.home) !== realpathSync(home)
            )
              return fail()
            check()
            child.send({
              origin,
              ticket,
              protocol: launch.protocol,
              model: launch.model,
              prompt: turn.prompt,
              history: launch.history,
              tools: tools.map(({ name, description, parameters }) => ({
                name,
                description,
                parameters,
              })),
            })
            break
          }
          case 'text':
            turn.text(message.text)
            break
          case 'tool': {
            check()
            const tool = tools.find(({ name }) => name === message.name)

            if (!tool) return fail()
            void tool
              .run(message.args, signal)
              .then((value) => {
                check()
                if (child.connected) child.send({ name: tool.name, result: value })
              })
              .catch(fail)
            break
          }
          case 'done':
            check()
            resolve(message)
            break
          case 'error':
            fail()
        }
      } catch {
        fail()
      }
    })
    child.stdin.end(launch.bytes)
  })

  return result.finally(() => {
    signal.removeEventListener('abort', abort)
    child.kill()
  })
}

export async function runTurn(launch: Launch, turn: Turn, baseUrl: string) {
  const bridge = await startCompatibleProviderBridge({
    protocol: launch.protocol,
    baseUrl,
    models: [launch.model],
    key: launch.key,
  })

  try {
    launch.check()
    const ticket = bridge.localSession()

    return await worker(launch, turn, bridge.origin, ticket)
  } finally {
    bridge.close()
  }
}
