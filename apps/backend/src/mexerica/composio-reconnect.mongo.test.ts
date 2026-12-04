import { createHash } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { claimPersonalCredential } from '@/lib/personal-credentials'
import { UNVERIFIED_COMPOSIO_LOGIN } from '@/lib/personal-credentials/composio'
import { personalCredentialPendingOAuth, personalCredentials } from '@/models'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()

async function stage(state: string, accountId: string) {
  await personalCredentialPendingOAuth().insertOne({
    _id: state,
    userId,
    provider: 'google-drive',
    codeHash: createHash('sha256').update(`code-${state}`).digest('hex'),
    staged: {
      providerUserId: accountId,
      login: UNVERIFIED_COMPOSIO_LOGIN,
      teamId,
      workspaceName: 'Team',
      composioAccountId: accountId,
      encryptedRefreshToken: null,
      accessTokenExpiresAt: null,
    },
    expiresAt: new Date(Date.now() + 60_000),
  })

  return claimPersonalCredential(userId, 'google-drive', state, `code-${state}`)
}

describe.skipIf(!mongoEnabled)('Composio reconnect without a verified login (MEP-83)', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await personalCredentials().deleteMany({ userId })
    await personalCredentialPendingOAuth().deleteMany({ userId })
    await closeDb()
  })

  test('each connection without a read login is its own record; the first keeps its account', async () => {
    const first = await stage('state-one', 'ca_first')
    const second = await stage('state-two', 'ca_second')

    expect(second.id).not.toBe(first.id)
    const rows = await personalCredentials()
      .find({ userId, provider: 'google-drive' })
      .sort({ createdAt: 1 })
      .toArray()

    expect(rows.map((row) => [row._id.toHexString(), row.composioAccountId])).toEqual([
      [first.id, 'ca_first'],
      [second.id, 'ca_second'],
    ])
  })
})
