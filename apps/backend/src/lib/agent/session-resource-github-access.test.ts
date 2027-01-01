import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useByosAccount } from '@/lib/test/doubles/byos-account'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useIdentity } from '@/lib/test/doubles/identity'

import { resourceCredentialAllowed } from './session-resource-lookup'

import type { AgentConversation } from './db'
import type { BindingAccess } from '@/models'

let access: BindingAccess | undefined

const roles = new Map<string, string>()

beforeEach(() => {
  roles.clear()
  roles.set('owner', 'EDITOR').set('teammate', 'EDITOR')
})
useIdentity({
  getTeamMembership: async (userId: string) => {
    const role = roles.get(userId)

    return (role ? { role } : null) as never
  },
})
// Every other kind of credential is offered as none.
const offered = new Proxy(
  { githubInstallations: [{ installationId: '7' }] } as Record<string, unknown>,
  {
    get: (target, key: string) => target[key] ?? [],
  },
)

useCredentialOptions({ getAgentCredentialOptions: async () => offered as never })
useByosAccount({ findGithubInstallation: async () => ({ installationId: 7, access }) })

const conversation = {
  sessionId: 'session',
  userId: 'owner',
  teamId: new ObjectId().toHexString(),
  credentialAccess: { githubInstallationIds: ['7'] },
} as unknown as AgentConversation
const allowed = (actorId: string) =>
  resourceCredentialAllowed(conversation, { provider: 'github', integrationId: '7' }, actorId)
const listOf = (memberAllowList: string[]) => ({
  memberAllowList,
  updatedAt: new Date(),
  updatedBy: 'admin',
})

test('a GitHub installation without a list stays open to the conversation', async () => {
  access = undefined
  expect(await allowed('owner')).toBe(true)
})

test('a GitHub installation is refused unless the sender and the owner are both listed', async () => {
  access = listOf(['owner'])
  expect(await allowed('owner')).toBe(true)
  expect(await allowed('teammate')).toBe(false)
  access = listOf(['teammate'])
  expect(await allowed('teammate')).toBe(false)
  access = listOf(['owner', 'teammate'])
  expect(await allowed('teammate')).toBe(true)
})

test('a shared installation follows the current role of the owner and the sender', async () => {
  for (const list of [undefined, listOf(['*']), listOf(['owner', 'teammate'])]) {
    access = list
    for (const [owner, teammate, expected] of [
      ['ADMINISTRATOR', 'EDITOR', true],
      ['EDITOR', 'EDITOR', true],
      ['VIEWER', 'EDITOR', false],
      ['EDITOR', 'VIEWER', false],
    ] as const) {
      roles.set('owner', owner).set('teammate', teammate)
      expect([owner, teammate, await allowed('teammate')]).toEqual([owner, teammate, expected])
    }
    roles.set('owner', 'VIEWER')
    expect(await allowed('owner')).toBe(false)
  }
})

test('a Viewer keeps their own private installation, and someone who left has none', async () => {
  access = { ...listOf(['owner']), ownerUserId: 'owner' }
  roles.set('owner', 'VIEWER')
  expect(await allowed('owner')).toBe(true)
  roles.delete('owner')
  expect(await allowed('owner')).toBe(false)
  access = undefined
  roles.set('owner', 'EDITOR').delete('teammate')
  expect(await allowed('teammate')).toBe(false)
})

test('an installation added after an All selection was stored is still selected', async () => {
  access = undefined
  const stale = {
    ...conversation,
    credentialAccess: { allCredentials: true, githubInstallationIds: [] },
  }

  expect(
    await resourceCredentialAllowed(stale as unknown as AgentConversation, {
      provider: 'github',
      integrationId: '7',
    }),
  ).toBe(true)
})
