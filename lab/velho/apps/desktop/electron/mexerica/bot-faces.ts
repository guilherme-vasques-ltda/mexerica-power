import { stillCurrent } from '../account-request.ts'
import { callJson } from '../agent/http.ts'

import type { SignedIn } from '../account-request.ts'

export async function botFaceCapabilities(account: SignedIn) {
  try {
    const features = await callJson<{ roleAvatars?: unknown; visualOnlyAvatar?: unknown } | null>(
      'GET',
      '/agent/bots/capabilities',
      undefined,
      3000,
      account,
    )

    return {
      roleAvatars: features?.roleAvatars === true,
      visualOnlyAvatar: features?.visualOnlyAvatar === true,
    }
  } catch {
    stillCurrent(account)

    return { roleAvatars: false, visualOnlyAvatar: false }
  }
}

export async function supportsBotRoles(account: SignedIn) {
  return (await botFaceCapabilities(account)).roleAvatars
}
