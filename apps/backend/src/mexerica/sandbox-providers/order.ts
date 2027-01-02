import { createHash } from 'node:crypto'

import { SandboxError } from '@opencoredev/sandbox-sdk'

import { AppError } from '@/lib/errors'

import { createLimits } from './providers'

import type { Provider } from '@opencoredev/sandbox-sdk/provider'

export type SdkOrder = {
  requestId: string
  stopAfterSeconds: number
  size?: string
  ordered: (machineId: string) => Promise<void>
}

export function sdkError(error: unknown): AppError {
  if (error instanceof SandboxError) {
    if (error.code === 'auth')
      return new AppError(400, 'box_account_key_rejected', 'Check the provider credentials.')
    if (error.code === 'quota')
      return new AppError(402, 'box_quota', 'The account has reached a provider limit.')
    if (error.code === 'unsupported' || error.code === 'invalid_argument')
      return new AppError(
        400,
        'box_unsupported',
        'This computer does not support the requested settings.',
      )
  }

  return new AppError(503, 'box_unavailable', 'Could not reach the provider. Try again.')
}

export function missing(error: unknown): boolean {
  return error instanceof SandboxError && error.code === 'not_found'
}

function orderKey(requestId: string) {
  if (!requestId) throw new AppError(400, 'box_order', 'The order is missing.')

  return `mx-${createHash('sha256').update(requestId).digest('hex').slice(0, 32)}`
}

/** Only a server-issued order id can identify the pending operation. Never create on recovery. */
export async function recoverSdkOrder(
  provider: Provider,
  requestId: string,
): Promise<string | null> {
  const key = orderKey(requestId)
  // Boxd find() wakes unrelated sleeping VMs to read their markers. Only scan active ones.
  const match =
    provider.name === 'boxd'
      ? (await provider.list({ mexerica: key })).find((box) => box.key === key)
      : await provider.find(key)

  if (!match) return null
  if (match.key !== key || match.labels.mexerica !== key)
    throw new AppError(409, 'box_state', 'The account returned a different computer.')

  return match.id
}

function sizeOf(provider: Provider, size?: string) {
  if (size === undefined) return
  if (
    !provider.capabilities.has('size') ||
    (size !== 'small' && size !== 'medium' && size !== 'large')
  )
    throw new AppError(400, 'box_size', 'This computer size does not exist.')

  return size
}

/** One create call only. A lost reply must go through recovery, never another order. */
export async function createSdkMachine(provider: Provider, input: SdkOrder): Promise<string> {
  const key = orderKey(input.requestId)
  const size = sizeOf(provider, input.size)
  const limits = createLimits(provider.name, input.stopAfterSeconds)
  const box = await provider
    .create({
      key,
      labels: { mexerica: key },
      size,
      ...limits,
      signal: AbortSignal.timeout(10 * 60_000),
    })
    .catch((error: unknown) => {
      throw sdkError(error)
    })

  try {
    await input.ordered(box.id)
  } catch (error) {
    // The caller no longer owns the order, or lost its database acknowledgement.
    // If cleanup fails the pending order can still be recovered by the same key.
    await provider.destroy(box.id).catch((cause: unknown) => {
      if (!missing(cause)) throw sdkError(cause)
    })
    throw error
  }

  return box.id
}
