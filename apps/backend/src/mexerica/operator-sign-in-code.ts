import { issueEmailOtpCode } from '@/lib/email-otp'

import { assertEmailNotDisposable } from './disposable-email'

/** The code `mexerica-admin` hands over: never for a temporary address. */
export async function issueOperatorSignInCode(
  email: string,
  issue: (email: string) => Promise<string> = issueEmailOtpCode,
): Promise<string> {
  assertEmailNotDisposable(email)

  return issue(email)
}
