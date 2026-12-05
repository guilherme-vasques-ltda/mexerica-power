import { getNuphosUserById } from '@/lib/identity'

import { isMexericaDisposableEmail } from './disposable-email'

/** Whether the account behind this id is on a temporary address, so it is given no new token. */
export async function hasDisposableAccount(userId: string): Promise<boolean> {
  const user = await getNuphosUserById(userId)

  return user !== null && isMexericaDisposableEmail(user.email)
}
