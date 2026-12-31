// Signing in again: what may be written is neither lost nor widened, and a sign-in that fails
// leaves no authorization standing.
import { describe, expect, test } from 'bun:test'

import { inboxOf } from '../list'
import { inboxAccounts } from '../store'

import { asana, deps, owner, signIn, useReplySuite } from './reply-suite.fixture'

const testUri = process.env.TEST_MONGODB_URI
const revokes = () => asana.paths().filter((path) => path.endsWith('oauth_revoke')).length
const canReply = async () =>
  (await inboxOf(owner, deps())).accounts.map((account) => account.canReply)

describe.skipIf(!testUri)('personal Inbox: signing in to Asana again', () => {
  useReplySuite(testUri)

  test('connecting the same account again keeps the authorization that writes', async () => {
    await signIn({ write: true })
    const before = (await inboxAccounts().findOne({}))!.grant
    const again = await signIn({})

    expect(again.asked).not.toContain('stories:write')
    expect(await canReply()).toEqual([true])
    expect((await inboxAccounts().findOne({}))!.grant).toEqual(before)
    expect(revokes()).toBe(0)
  })

  test('another account connected afterwards gets no permission it did not ask', async () => {
    await signIn({ write: true })
    asana.me = { gid: '902', name: 'Carla Exemplo', email: 'carla@example.test' }
    const other = await signIn({})

    expect(other.asked).not.toContain('stories:write')
    expect((await inboxAccounts().findOne({ externalUserId: '902' }))!.scopes).not.toContain(
      'stories:write',
    )
  })

  test('an account to be connected again takes what the new sign-in grants', async () => {
    await signIn({ write: true })
    await inboxAccounts().updateOne({}, { $set: { status: 'reconnect' } })
    await signIn({})

    expect(await canReply()).toEqual([false])
  })

  test('a sign-in failing on workspaces is revoked, and not while the account is in use', async () => {
    asana.failures.set('/workspaces', { status: 500 })
    await signIn().catch(() => 0)
    expect(revokes()).toBe(1)
    asana.failures.clear()
    await signIn()
    asana.failures.set('/workspaces', { status: 500 })
    await signIn().catch(() => 0)
    expect(revokes()).toBe(1)
  })

  test('a sign-in failing on /users/me is revoked when the token answer names the account', async () => {
    const body = { access_token: 'x', refresh_token: 'y', expires_in: 3600, data: { gid: '900' } }

    asana.failures.set('/-/oauth_token', { status: 200, body: JSON.stringify(body) })
    asana.failures.set('/users/me', { status: 500 })
    await signIn().catch(() => 0)

    expect(revokes()).toBe(1)
  })
})
