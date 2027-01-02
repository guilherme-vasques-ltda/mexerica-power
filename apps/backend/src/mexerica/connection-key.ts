import { sha256Hex } from '@/mexerica/sha256-hex'

import type { PersonalCredential } from '@/models'

type Identity = Pick<PersonalCredential, 'providerUserId' | 'composioAccountId' | 'login'>

export function verifiedLogin(login: string) {
  return login.trim() !== '' && login !== 'Google account' && login !== 'Microsoft account'
}

// Composio gives each sign-in a new id. A generic profile must never identify two grants.
export function connectionKey(userId: string, provider: string, identity: Identity) {
  const account = identity.composioAccountId
    ? verifiedLogin(identity.login)
      ? ['login', identity.login]
      : ['connection', identity.composioAccountId]
    : ['id', identity.providerUserId]

  return sha256Hex(JSON.stringify([userId, provider, account]))
}
