import { connectSandbox, SandboxError } from '@opencoredev/sandbox-sdk'

import type { Provider, SandboxInfo } from '@opencoredev/sandbox-sdk/provider'

export type Binding = { provider: 'instabox' | 'boat' | 'stock' | 'external'; id: string }

export type Outcome =
  | { status: 'ok'; result: { stdout: string; stderr: string; exitCode: number } }
  | { status: 'timeout' | 'device_disconnected' | 'unsupported' }

type Execute = (command: string, signal: AbortSignal) => Promise<Outcome>
type Transfer<T extends object> = { transfer: { upload(): Promise<T>; download(): Promise<T> } }
type Operation<T extends object> =
  { kind: 'exec'; execute: Execute } | { kind: 'upload' | 'download'; send: () => Promise<T> }

function unsupported(): never {
  throw new SandboxError('Operation unavailable for this computer session', { code: 'unsupported' })
}

/**
 * A provider can use one authorized stream. The host owns the working directory, activity
 * accounting and cancellation. No idle reaper, provider credentials or general file API:
 * the host exchanges files only through conversation-scoped transfers.
 */
function session<T extends object>(binding: Binding, operation: Operation<T>) {
  const { id } = binding
  const info: SandboxInfo = { id, key: id, state: 'running', createdAt: Date.now(), labels: {} }
  let closed = false
  let used = false
  let failure: 'unsupported' | 'device_disconnected' | undefined

  function check(target: string) {
    if (closed || !id || target !== id) unsupported()
  }

  function claim(target: string) {
    check(target)
    if (used) unsupported()
    used = true
  }

  function close(target: string) {
    if (target !== id) unsupported()
    closed = true
    return Promise.resolve()
  }

  const provider: Provider<undefined, never, Transfer<T>> = {
    name: binding.provider,
    keyMode: 'exact',
    capabilities: new Set<never>(),
    processMode: 'unsupported',
    inlineActivity: true,
    create: unsupported,
    connect: async (target) => {
      check(target)
      return info
    },
    find: async (key) => (!closed && key === id ? info : undefined),
    list: async (labels) => (!closed && !Object.keys(labels).length ? [info] : []),
    close,
    destroy: close,
    native: () => undefined,
    previewUrl: unsupported,
    files: {
      read: unsupported,
      write: unsupported,
      list: unsupported,
      stat: unsupported,
      remove: unsupported,
      mkdir: unsupported,
    },
    exec: async (target, input) => {
      claim(target)
      if (operation.kind !== 'exec' || !input.signal) unsupported()
      if (input.signal.aborted) return { exitCode: null, timedOut: true }
      const outcome = await operation.execute(input.command, input.signal)

      if (outcome.status !== 'ok') {
        if (outcome.status !== 'timeout') failure = outcome.status
        return { exitCode: null, timedOut: outcome.status === 'timeout' }
      }
      const { stdout, stderr, exitCode } = outcome.result
      input.onChunk({ stream: 'stdout', text: stdout })
      input.onChunk({ stream: 'stderr', text: stderr })
      return { exitCode, timedOut: false }
    },
    extensions: {
      transfer: (target) => ({
        upload: async () => {
          claim(target)
          if (operation.kind !== 'upload') unsupported()
          return operation.send()
        },
        download: async () => {
          claim(target)
          if (operation.kind !== 'download') unsupported()
          return operation.send()
        },
      }),
    },
  }

  return {
    // These sessions never create or store SDK secrets on a customer's machine.
    open: () => connectSandbox(provider, id, { recoverSecrets: false }),
    failure: () => failure,
  }
}

export async function runCommand(
  binding: Binding,
  command: string,
  timeoutMs: number,
  execute: Execute,
): Promise<Outcome> {
  const stream = session(binding, { kind: 'exec', execute })
  await using box = await stream.open()
  // Existing hosts bound each stream in characters, whereas the SDK counts bytes.
  const result = await box.run(command, { timeoutMs, maxOutputBytes: 4 * 1024 * 1024 })
  const failure = stream.failure()

  if (failure) return { status: failure }
  if (result.timedOut) return { status: 'timeout' }
  if (result.exitCode === null || result.truncated) return { status: 'device_disconnected' }
  const { stdout, stderr, exitCode } = result
  return { status: 'ok', result: { stdout, stderr, exitCode } }
}

export async function transferFile<T extends object>(
  binding: Binding,
  kind: 'upload' | 'download',
  send: () => Promise<T>,
): Promise<T> {
  await using box = await session(binding, { kind, send }).open()
  return await box.ext.transfer[kind]()
}
