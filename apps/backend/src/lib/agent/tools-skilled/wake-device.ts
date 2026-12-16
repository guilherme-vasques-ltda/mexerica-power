import { AppError } from '@/lib/errors'

/** Wakes a paused Box for a command: null once it is up, else why not. A plan refusal (402) says why. */
export async function wakeRefusal(deviceId: string, wake: (() => Promise<boolean>) | undefined) {
  if (!wake) return null
  const woke = await wake().catch((error: unknown) =>
    error instanceof AppError && error.status === 402 ? error.message : false,
  )

  if (woke === true) return null
  if (woke !== false) return { reason: 'box_vcpu_limit' as const, error: woke }

  return {
    reason: 'device_unavailable' as const,
    error: `Device ${deviceId} is a Box that could not be resumed; try again shortly.`,
  }
}
