// One approved order, one command. Never retry an uncertain create or run elsewhere.
import { randomUUID } from 'node:crypto'

import { connectSandbox, SandboxError } from '@opencoredev/sandbox-sdk'

import { deviceAccessDeps } from '@/lib/agent/devices/box-access'

import { accountLimit } from '../box-accounts/limit'
import { boxAccountKey } from '../box-accounts/store'
import { cloudMachineLifecycleDeps, endCloudMachine } from '../box-drivers/lifecycle'
import { createSdkMachine, providerFor } from '../sandbox-providers'

import type { LocalExecDispatchOutcome } from '@/lib/agent/devices/dispatch'
import type { CloudMachine, CloudMachineStore } from '../box-drivers/machines'
import type { Provider } from '@opencoredev/sandbox-sdk/provider'

const LIFETIME_SECONDS = 12 * 60
const MAX_BYTES = 64 * 1024

type FreshInput = {
  userId: string
  teamId: string
  accountId: string
  provider: string
  updatedAt: Date
  size?: string
  command: string
  timeoutMs: number
}

type FreshOutcome = LocalExecDispatchOutcome & { cleanupPending?: boolean }

export type FreshDeps = {
  role: (userId: string, teamId: string) => Promise<string | null>
  key: typeof boxAccountKey
  reserve: ReturnType<typeof accountLimit>
  sdk: typeof providerFor
  machines: Pick<CloudMachineStore, 'insert' | 'setMachine' | 'remove'>
  end: (row: CloudMachine) => Promise<void>
}

function defaults(): FreshDeps {
  const lifecycle = cloudMachineLifecycleDeps()

  return {
    role: deviceAccessDeps.role,
    key: boxAccountKey,
    reserve: accountLimit(),
    sdk: providerFor,
    machines: lifecycle.machines,
    end: (row) => endCloudMachine(lifecycle, row),
  }
}

async function execute(
  provider: Provider,
  id: string,
  input: FreshInput,
  expiresAt: Date,
): Promise<LocalExecDispatchOutcome> {
  const remaining = expiresAt.getTime() - Date.now()

  if (remaining <= 0) return { status: 'timeout' }
  const signal = AbortSignal.timeout(remaining)
  const box = await connectSandbox(provider, id, { recoverSecrets: false, signal })

  try {
    const timeoutMs = Math.min(input.timeoutMs, expiresAt.getTime() - Date.now())

    if (timeoutMs <= 0) return { status: 'timeout' }
    const result = await box.run(input.command, { timeoutMs, signal, maxOutputBytes: MAX_BYTES })

    if (result.timedOut || signal.aborted || result.exitCode === null) return { status: 'timeout' }
    // The SDK caps streams independently. Keep the entire response within one budget.
    const stdout = new TextDecoder().decode(Buffer.from(result.stdout).subarray(0, MAX_BYTES), {
      stream: true,
    })
    const limit = Math.max(0, MAX_BYTES - Buffer.byteLength(stdout))
    const stderr = new TextDecoder().decode(Buffer.from(result.stderr).subarray(0, limit), {
      stream: true,
    })

    return { status: 'ok', result: { exitCode: result.exitCode, stdout, stderr } }
  } finally {
    await box.close()
  }
}

async function run(input: FreshInput, deps: FreshDeps): Promise<FreshOutcome> {
  const { userId, teamId, accountId, provider, updatedAt, size, timeoutMs } = input

  if (
    !input.command.trim() ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > LIFETIME_SECONDS * 1000
  )
    return { status: 'unsupported' }
  if ((await deps.role(userId, teamId)) !== 'ADMINISTRATOR') return { status: 'unsupported' }
  if (!(await deps.reserve({ teamId }, provider, 'create', { accountId, size })))
    return { status: 'unsupported' }
  const createdAt = new Date()
  const expiresAt = new Date(createdAt.getTime() + LIFETIME_SECONDS * 1000)
  const row: CloudMachine = {
    _id: randomUUID(),
    teamId,
    provider,
    accountId,
    userId,
    createdBy: userId,
    createdAt,
    expiresAt,
    ephemeral: true,
    sandboxTask: true,
    ...(size ? { size } : {}),
  }

  await deps.machines.insert(row)

  // Register first so a simultaneous account removal or rotation cannot strand a paid VM.
  let sdk: Provider

  try {
    if ((await deps.role(userId, teamId)) !== 'ADMINISTRATOR') throw new Error('Order cancelled.')
    sdk = deps.sdk(provider, await deps.key(teamId, accountId, { provider, updatedAt }))
  } catch {
    // Nothing was submitted to the provider, so do not attempt remote recovery.
    await deps.machines.remove(row._id)

    return { status: 'unsupported' }
  }

  let outcome: FreshOutcome
  let cleanupPending = false

  try {
    const id = await createSdkMachine(sdk, {
      requestId: row._id,
      stopAfterSeconds: LIFETIME_SECONDS,
      size,
      ordered: async (machineId) => {
        if (!machineId || !(await deps.machines.setMachine(row._id, machineId)))
          throw new Error('Order cancelled.')
      },
    })

    outcome = await execute(sdk, id, input, expiresAt)
  } catch (error) {
    outcome = {
      status:
        error instanceof SandboxError && error.code === 'timeout'
          ? 'timeout'
          : 'device_disconnected',
    }
  } finally {
    try {
      await deps.end(row)
    } catch {
      cleanupPending = true
    }
  }

  return cleanupPending ? { ...outcome, cleanupPending } : outcome
}

export async function runFresh(input: FreshInput, deps = defaults()): Promise<FreshOutcome> {
  try {
    return await run(input, deps)
  } catch {
    // Never expose a provider response, a credential or the original command.
    return { status: 'device_disconnected' }
  }
}
