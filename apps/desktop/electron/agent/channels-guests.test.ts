// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('../client-version.ts', {
  namedExports: { CLIENT_VERSION_HEADER: 'x-test', CLIENT_VERSION_VALUE: 'test' },
})

const { authSession } = await import('../auth-session.ts')
const { addChannelAgent, getTeamDirectory, postChannelMessage } = await import('./channels.ts')

const sent: { path: string; body: unknown }[] = []

mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
  const { pathname, search } = new URL(url)

  sent.push({
    path: `${pathname}${search}`,
    body: init.body === undefined ? undefined : (JSON.parse(String(init.body)) as unknown),
  })

  return Response.json(pathname.endsWith('/team-directory') ? { members: [] } : { agents: [] })
})
authSession.set('test-session', 'u')

test('the directory is asked for teammates’ Bots, which this app adds after its notice', async () => {
  sent.length = 0
  await getTeamDirectory('team')
  assert.deepEqual(sent, [{ path: '/agent/team-directory?teamId=team&guests=1', body: undefined }])
})

test('only a teammate’s Bot says the person saw who can read the chat', async () => {
  sent.length = 0
  await addChannelAgent('chat', 'team', 'mine')
  await addChannelAgent('chat', 'team', 'theirs', true)
  assert.deepEqual(
    sent.map(({ body }) => body),
    [{ sessionId: 'mine' }, { sessionId: 'theirs', ownerReadsNoticed: true }],
  )
})

test('the channel request transmits call and reference picks and keeps text-only sends valid', async () => {
  sent.length = 0
  await postChannelMessage('chat', 'team', '@Review @Review', 'explicit', undefined, [
    'agent:wake:first',
    'agent:reference:second',
  ])
  await postChannelMessage('chat', 'team', '@Review', 'legacy')
  assert.deepEqual((sent[0]?.body as { botMentions: unknown }).botMentions, [
    { id: 'first', mode: 'wake' },
    { id: 'second', mode: 'reference' },
  ])
  assert.ok(!Object.hasOwn(sent[1]?.body as object, 'botMentions'))
})
