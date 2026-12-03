import { stillCurrent } from '../account-request.ts'
import { callJson } from '../agent/http.ts'

import type { SignedIn } from '../account-request.ts'

export async function supportsBotRoles(account: SignedIn): Promise<boolean> {
  try {
    const features = await callJson<{ roleAvatars?: unknown } | null>(
      'GET',
      '/agent/bots/capabilities',
      undefined,
      3000,
      account,
    )

    return features?.roleAvatars === true
  } catch {
    stillCurrent(account)

    return false
  }
}
