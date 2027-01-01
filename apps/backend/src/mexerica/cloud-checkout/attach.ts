import { AppError } from '@/lib/errors'

import type { AttachIntent, SalePorts } from './ports'

/** Well inside the minute after which another attempt may take the turn. */
export const ATTACH_TIMEOUT_MS = 20_000

/** Opens a payment page or gives up in time, telling the provider's side to close what it opened. */
export async function attachInTime(
  ports: Pick<SalePorts, 'attach'>,
  intent: AttachIntent,
  timeoutMs = ATTACH_TIMEOUT_MS,
) {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new AppError(503, 'payment_page_timeout', 'The payment page took too long to open'))
    }, timeoutMs)
  })

  try {
    await Promise.race([ports.attach(intent, { signal: controller.signal }), late])
  } finally {
    clearTimeout(timer)
  }
}
