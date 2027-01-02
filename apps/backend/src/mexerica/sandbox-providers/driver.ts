import { AppError } from '@/lib/errors'

import { boxAccountKey, findBoxAccount, markBoxAccountKeyRejected } from '../box-accounts/store'

import { controlState, verifyAccount } from './control'
import { createSdkMachine, missing, recoverSdkOrder, sdkError } from './order'
import { providerFor } from './providers'

import type { SdkName } from './providers'
import type { BoxDriver, CloudMachineRef, HostStart } from '../box-drivers/types'
import type { Provider } from '@opencoredev/sandbox-sdk/provider'

type Scope = Pick<CloudMachineRef, 'teamId' | 'accountId'>
type DriverDeps = {
  key: (teamId: string, accountId: string, provider: string) => Promise<string>
  state?: typeof controlState
  sdk: (provider: string, key: string) => Provider
  rejected?: typeof markBoxAccountKeyRejected
}

export const live: DriverDeps = {
  key: async (teamId, id, provider) => {
    const account = await findBoxAccount(teamId, id)

    if (account?.provider !== provider) throw unavailable()

    // A marked key is still tried: ending a machine that bills matters more than the mark.
    return boxAccountKey(teamId, id)
  },
  state: controlState,
  sdk: providerFor,
  rejected: markBoxAccountKeyRejected,
}

const KEY_REJECTED = 'box_account_key_rejected'

function unavailable() {
  return new AppError(404, 'box_account_not_found', 'No such account in this team.')
}

async function command(provider: Provider, id: string, step: HostStart, detached = false) {
  const output: string[] = []
  let bytes = 0
  // Keep the credential in the host environment only. Capturing it in the command would
  // also put it in the sandbox's command history. The join confirms actual readiness.
  const text = detached
    ? `nohup sh -c '${step.command.replaceAll("'", "'\\''")}' </dev/null >/dev/null 2>&1 &`
    : step.command
  const timeoutMs = detached ? 30000 : 540000
  const result = await provider.exec(id, {
    command: text,
    env: step.envs,
    cwd: '/',
    timeoutMs,
    signal: AbortSignal.timeout(timeoutMs),
    onChunk: (chunk) => {
      if (chunk.stream !== 'stdout' || bytes > 1048576) return
      bytes += Buffer.byteLength(chunk.text)
      if (bytes <= 1048576) output.push(chunk.text)
    },
  })

  if (result.timedOut || result.exitCode !== 0 || bytes > 1048576)
    throw new AppError(503, 'box_unavailable', 'The computer could not finish this step.')

  return output.join('')
}

const canPause = new Set<SdkName>([
  'agent37',
  'archil',
  'boxd',
  'buddy',
  'e2b',
  'freestyle',
  'maritime',
  'sandboxer',
  'styne',
  'superserve',
  'tenki',
  'upstash',
  'vercel',
])

export function sdkDriver(name: SdkName, deps: DriverDeps = live): BoxDriver {
  /** One machine may be out of the key's reach: only a refused account lookup condemns the key. */
  async function refusesKey(key: string) {
    try {
      await verifyAccount(deps.sdk(name, key), key)

      return false
    } catch (error) {
      return (error instanceof AppError ? error : sdkError(error)).code === KEY_REJECTED
    }
  }

  async function withAccount<T>(
    scope: Scope,
    action: (provider: Provider, key: string) => Promise<T>,
  ): Promise<T> {
    const { teamId, accountId } = scope

    if (!teamId || !accountId) throw unavailable()
    const key = await deps.key(teamId, accountId, name)

    try {
      return await action(deps.sdk(name, key), key)
    } catch (error) {
      const failure = error instanceof AppError ? error : sdkError(error)

      if (failure.code === KEY_REJECTED && (await refusesKey(key)))
        await deps.rejected?.(teamId, accountId, key).catch(() => undefined)
      throw failure
    }
  }

  const withMachine = <T>(
    ref: CloudMachineRef,
    action: (provider: Provider, key: string) => Promise<T>,
  ) =>
    withAccount(ref, async (provider, key) => {
      try {
        return await action(provider, key)
      } finally {
        await provider.close?.(ref.machineId)
      }
    })

  const driver: BoxDriver = {
    provider: name,
    ephemeral: !canPause.has(name),
    desktop: false,
    macos: false,
    account: {
      verifyKey: async (key) => {
        try {
          await verifyAccount(deps.sdk(name, key), key)
        } catch (error) {
          if (error instanceof AppError) throw error
          throw sdkError(error)
        }
      },
    },
    create: async (input) => {
      const { requestId, ordered, stopAfterSeconds, size } = input

      if (!requestId || !ordered || !stopAfterSeconds) throw unavailable()

      return withAccount(input, async (provider) => {
        const machineId = await createSdkMachine(provider, {
          requestId,
          ordered,
          stopAfterSeconds,
          size,
        })

        try {
          if (input.setup) await command(provider, machineId, input.setup)
          await command(provider, machineId, input.host, true)

          return { machineId, teamId: input.teamId, accountId: input.accountId }
        } finally {
          await provider.close?.(machineId)
        }
      })
    },
    recoverOrder: (request) =>
      withAccount(request, (provider) => recoverSdkOrder(provider, request.requestId)),
    state: (ref) =>
      withMachine(ref, async (provider, key) => {
        try {
          const state = await deps.state?.(name, key, ref.machineId)

          if (state) return state
          const info = await provider.connect(ref.machineId)

          return info.state === 'running' ? 'running' : 'paused'
        } catch (error) {
          if (missing(error)) return 'gone'
          throw error
        }
      }),
    destroy: (ref) =>
      withMachine(ref, async (provider) => {
        try {
          await provider.destroy(ref.machineId)
        } catch (error) {
          if (!missing(error)) throw error
        }

        return true
      }),
    run: (ref, step) =>
      withMachine(ref, async (provider) => {
        const info = await provider.connect(ref.machineId)

        if (info.state !== 'running')
          throw new AppError(409, 'box_state', 'Start this computer first.')

        return command(provider, ref.machineId, step)
      }),
  }

  if (canPause.has(name)) {
    driver.pause = (ref) =>
      withMachine(ref, async (provider) => {
        if (!provider.pause) throw unavailable()
        await provider.pause(ref.machineId)
      })
    driver.resume = (ref, host) =>
      withMachine(ref, async (provider) => {
        if (!provider.resume) throw unavailable()
        await provider.resume(ref.machineId)
        await command(provider, ref.machineId, host, true)
      })
  }

  return driver
}
