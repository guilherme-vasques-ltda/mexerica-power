// Ending a deleted account's own connections at the service that gave them. Unlike a person
// disconnecting one, which is best effort, this throws until the service confirms the end.
import { deleteComposioAccount } from '@/lib/personal-credentials/composio'
import { githubOAuthClient, revokeGithubToken } from '@/lib/personal-credentials/github'
import { isGoogleProvider } from '@/lib/personal-credentials/google'
import { currentToken } from '@/lib/personal-credentials/handout'
import { revokeLinearToken } from '@/lib/personal-credentials/revoke'
import { open } from '@/lib/personal-credentials/seal'
import { personalCredentialPendingOAuth, personalCredentials } from '@/models'

import { revokeAtGoogle } from './google-direct-revocations'

import type { PersonalCredential } from '@/models'

type Grant = Pick<
  PersonalCredential,
  'provider' | 'composioAccountId' | 'encryptedAccessToken' | 'encryptedRefreshToken'
>

const revokeToken = (provider: Grant['provider'], token: string) => {
  if (provider !== 'github') return revokeLinearToken(token)
  if (!githubOAuthClient()) throw new Error('GitHub sign-in is not configured')

  return revokeGithubToken(token)
}

/** True when the grant needed nothing more than its stored tokens to end. */
async function endStored(grant: Grant): Promise<boolean> {
  if (grant.composioAccountId) {
    await deleteComposioAccount(grant.composioAccountId)

    return true
  }
  if (!isGoogleProvider(grant.provider)) return false
  for (const sealed of [grant.encryptedRefreshToken, grant.encryptedAccessToken])
    if (sealed) await revokeAtGoogle(open(grant.provider, sealed))

  return true
}

async function endCredential(doc: PersonalCredential) {
  if (await endStored(doc)) return
  const current = await currentToken(doc)

  if (current) return revokeToken(doc.provider, current.token)
  const after = await personalCredentials().findOne({ _id: doc._id })

  // The service refused to renew it: the grant had already ended there.
  if (!after || after.reconnectRequiredAt || !after.encryptedAccessToken) return
  throw new Error(`${doc.provider} did not renew the token to revoke`)
}

/** Every connection of the person's, and every one they had started. Safe to repeat. */
export async function endPersonalCredentials(userId: string) {
  for (const pending of await personalCredentialPendingOAuth().find({ userId }).toArray()) {
    const { provider, staged, composioAccountId } = pending
    const grant: Grant = { encryptedRefreshToken: null, ...staged, provider }

    if (composioAccountId) grant.composioAccountId = composioAccountId
    if (!(await endStored(grant)) && grant.encryptedAccessToken)
      await revokeToken(provider, open(provider, grant.encryptedAccessToken))
  }
  for (const doc of await personalCredentials().find({ userId }).toArray()) await endCredential(doc)
}
