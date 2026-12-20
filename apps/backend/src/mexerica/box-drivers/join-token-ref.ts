// A machine's record keeps the id of the join token issued for it, which is the token's hash, so the
// token can be revoked before the machine ever uses it. The token itself is never stored.
import { hashDeviceSecret } from '@/lib/agent/devices/join-tokens'
import { db } from '@/lib/db'

export const joinTokenRef = (token: string) => hashDeviceSecret(token)

export async function revokeJoinToken(ref: string): Promise<void> {
  await db().collection<{ _id: string }>('agent_device_join_tokens').deleteOne({ _id: ref })
}
