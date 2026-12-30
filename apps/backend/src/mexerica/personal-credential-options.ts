// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isMicrosoftProvider } from '@/lib/personal-credentials/microsoft'
import { personalCredentials } from '@/models'

/** A Microsoft connection without a team cannot be offered to any team. */
export async function ownPersonalCredentialOptions(userId: string, teamId: string) {
  const docs = await personalCredentials()
    .find({ userId }, { projection: { provider: 1, login: 1, teamId: 1, reconnectRequiredAt: 1 } })
    .toArray()

  return docs
    .filter((doc) => doc.teamId === teamId || (!doc.teamId && !isMicrosoftProvider(doc.provider)))
    .map((doc) => ({
      id: doc._id.toHexString(),
      provider: doc.provider,
      login: doc.login,
      status: doc.reconnectRequiredAt ? ('reconnect_required' as const) : ('connected' as const),
    }))
}
