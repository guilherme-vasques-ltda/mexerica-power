// A permission-admin role is an authorization record, not an identity: it must
// never appear in the credential selection.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

const TEAM = new ObjectId()
const ACCOUNT = '123456789012'

const byosDoc = {
  _id: TEAM,
  awsRoles: [
    {
      id: new ObjectId(),
      roleArn: `arn:aws:iam::${ACCOUNT}:role/nuphos-operator`,
      createdAt: new Date(),
    },
    {
      id: new ObjectId(),
      roleArn: `arn:aws:iam::${ACCOUNT}:role/nuphos-breakglass`,
      createdAt: new Date(),
      purpose: 'permission-admin' as const,
    },
  ],
  gcpServiceAccounts: [],
  azureAccounts: [],
}

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve(byosDoc),
      find: () => ({ toArray: () => Promise.resolve([]) }),
    }),
  }),
})

const { getAgentCredentialOptions } = await import('./agent/credential-options')

describe('permission-admin stays out of the agent credential surface', () => {
  test('a permission-admin role is never offered as a credential', async () => {
    const options = await getAgentCredentialOptions(TEAM.toHexString(), 'u1')

    expect(options.awsRoles.map((r) => r.roleArn)).toEqual([
      `arn:aws:iam::${ACCOUNT}:role/nuphos-operator`,
    ])
  })
})
