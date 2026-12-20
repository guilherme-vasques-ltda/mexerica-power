import { AppError } from '@/lib/errors'

import type { ComputerWaitDelivery } from './dispatch'

export function waitDelivery(
  supported: boolean | undefined,
  authorize: () => Promise<ComputerWaitDelivery>,
): Promise<ComputerWaitDelivery> {
  if (supported) return authorize()

  return Promise.reject(
    new AppError(
      409,
      'computer_wait_unsupported',
      'Update the target computer to send this message',
    ),
  )
}
