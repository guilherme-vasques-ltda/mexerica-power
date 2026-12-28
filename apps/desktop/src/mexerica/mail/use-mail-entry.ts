// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMailState } from './queries'

import type { MailScope } from './client'

/**
 * Whether there is a way into E-mail: `null` for a server without it. A read that failed is not that
 * answer, so the entry stays and says so, also while it is being read again.
 */
export function useMailEntry(scope: MailScope) {
  const { data, errorUpdateCount } = useMailState(scope)
  const failed = data === undefined && errorUpdateCount > 0

  return data || failed ? { failed } : null
}
