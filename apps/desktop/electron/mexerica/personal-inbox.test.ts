import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { buildAtlasError } from '../atlas/error.ts'

let answer: () => Promise<unknown> = async () => ({})
const sent: unknown[][] = []

const opened: unknown[] = []

mock.module('../main/open-external.ts', {
  namedExports: { openExternal: async (url: unknown) => void opened.push(url) },
})
mock.module('../account-request.ts', {
  namedExports: { signedIn: async () => ({ signal: new AbortController().signal }) },
})
mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (...args: unknown[]) => {
      sent.push(args)

      return answer()
    },
  },
})

const inbox = await import('./personal-inbox.ts')

const returned = 'mexerica://personal-inbox-callback?state=s&code=c'

test('a server from before the Inbox sources shows nothing', async () => {
  answer = async () => {
    throw buildAtlasError('Route not found', 'route_not_found')
  }
  assert.equal(await inbox.listPersonalInbox('team'), null)
})

test('another failure is a failure, not an empty list', async () => {
  answer = async () => {
    throw buildAtlasError('boom', 'internal')
  }
  await assert.rejects(inbox.listPersonalInbox('team'))
})

test('a sign-in page off the list is not opened', async () => {
  answer = async () => ({ authorizeUrl: 'https://phishing.example/oauth' })
  await assert.rejects(inbox.startPersonalInbox('team', 'slack'))
})

test('only the sign-in this app started is finished, once', async () => {
  answer = async () => ({ authorizeUrl: 'https://slack.com/oauth/v2/authorize' })
  await inbox.startPersonalInbox('team', 'slack')
  sent.length = 0
  answer = async () => ({})
  assert.ok(inbox.isPersonalInboxUrl(returned))
  assert.deepEqual(await inbox.completePersonalInboxUrl(returned), {
    teamId: 'team',
    source: 'slack',
  })
  assert.equal(sent.length, 1)
  assert.deepEqual(await inbox.completePersonalInboxUrl(returned), {
    error: 'personal_inbox_not_found',
  })
  assert.equal(sent.length, 1)
})

test('signing in again tells the server the account and that writing was asked for', async () => {
  answer = async () => ({ authorizeUrl: 'https://slack.com/oauth/v2/authorize' })
  sent.length = 0
  opened.length = 0
  await inbox.personalInboxChannels['mexerica:personalInboxStart'](null, 'team', 'slack', {
    accountId: 'a1',
    write: true,
  })
  assert.partialDeepStrictEqual(sent[0]![2], { source: 'slack', accountId: 'a1', write: true })
  assert.deepEqual(opened, ['https://slack.com/oauth/v2/authorize'])
})

test('a reply says why it was not taken, and no answer is not a refusal', async () => {
  const reply = () =>
    inbox.personalInboxChannels['mexerica:personalInboxReply'](null, 'team', 'a1', {
      operationId: 'operation-000000000001',
      key: 'a1:C1:1.2',
      text: 'on it',
    })

  answer = async () => ({ state: 'sent' })
  sent.length = 0
  assert.deepEqual(await reply(), { state: 'sent' })
  assert.deepEqual(sent[0]!.slice(0, 2), ['POST', '/teams/team/personal-inbox/accounts/a1/replies'])
  answer = async () => {
    throw buildAtlasError('busy', 'personal_inbox_reply_busy')
  }
  assert.deepEqual(await reply(), { error: 'personal_inbox_reply_busy' })
  answer = async () => {
    throw new Error('timed out')
  }
  assert.deepEqual(await reply(), { error: 'no_answer' })
  answer = async () => ({ state: 'from a newer server' })
  assert.deepEqual(await reply(), { state: 'unknown' })
})

test('following a thread goes to its own route', async () => {
  answer = async () => ({ ok: true })
  sent.length = 0
  await inbox.personalInboxChannels['mexerica:personalInboxFollow'](
    null,
    'team',
    'a1',
    'a1:C1:1.2',
    true,
  )
  assert.deepEqual(sent[0]!.slice(0, 3), [
    'PUT',
    '/teams/team/personal-inbox/accounts/a1/follow',
    { key: 'a1:C1:1.2', following: true },
  ])
})
