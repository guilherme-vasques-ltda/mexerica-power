// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { matchModels } from '../../../mexerica/mention/modelHint.ts'
import { mentionQuery } from '../../../mexerica/mention/query.ts'

import {
  deviceDetail,
  matchDevices,
  matchMembers,
  matchSessions,
  sessionMentionUrl,
} from './composerMention.ts'

import type { TeamMember } from '../../../types'

const member = (id: string, name: string, email: string, removedAt?: string) =>
  ({
    id,
    name,
    username: id,
    email,
    avatarURL: '',
    role: 'EDITOR',
    joinedAt: '',
    removedAt,
  }) as TeamMember

test('a mention starts at a line start or after whitespace, never inside a word', () => {
  assert.equal(mentionQuery('@'), '')
  assert.equal(mentionQuery('hey @ali'), 'ali')
  assert.equal(mentionQuery('line\n@bo'), 'bo')
  assert.equal(mentionQuery('mail me at a@b'), null)
  // A space no longer ends the query (MEP-509): the menu closes because nothing matches it.
  assert.equal(mentionQuery('@alice done'), 'alice done')
  assert.deepEqual(
    matchMembers([member('a', 'Alice Chen', 'alice@example.test')], 'alice done'),
    [],
  )
})

test('members match by name or email, case-insensitively, skipping removed ones', () => {
  const members = [
    member('a', 'Alice Chen', 'alice@example.test'),
    member('b', 'Bob', 'bob@zeabur.com'),
    member('c', 'Carol', 'carol@zeabur.com', '2026-01-01'),
  ]

  assert.deepEqual(
    matchMembers(members, 'ALI').map((m) => m.id),
    ['a'],
  )
  assert.deepEqual(
    matchMembers(members, 'zeabur').map((m) => m.id),
    ['b'],
  )
  assert.deepEqual(
    matchMembers(members, '').map((m) => m.id),
    ['a', 'b'],
  )
})

test("a session mention is the session's canonical link", () => {
  assert.equal(sessionMentionUrl('t1', 's/1'), 'https://web.mexerica.app/teams/t1/agent/s%2F1')
})

test('devices match by label, case-insensitively', () => {
  const devices = [
    { deviceId: 'd1', label: "Ann's MacBook Pro", platform: 'darwin' },
    { deviceId: 'd2', label: 'build-box', platform: 'linux' },
  ]

  assert.deepEqual(
    matchDevices(devices, 'macbook').map((d) => d.deviceId),
    ['d1'],
  )
  assert.equal(matchDevices(devices, '').length, 2)
})

const mac = (deviceId: string, available?: boolean) => ({
  deviceId,
  label: 'MacBook-Pro.local',
  platform: 'darwin',
  available,
})

test('a device only gets a detail when another one has the same label', () => {
  const devices = [mac('aaaa1111', true), mac('bbbb2222', false)]

  assert.equal(deviceDetail(devices[0], devices), 'Online · 1111')
  assert.equal(deviceDetail(devices[1], devices), 'Offline · 2222')
  assert.equal(deviceDetail(devices[0], [devices[0]]), '')
})

test('chats match by title, first message or linked PR, never a channel or the chat itself', () => {
  const chat = (sessionId: string, title: string, extra = {}) =>
    ({ sessionId, title, firstMessage: '', lastActiveAt: '', ...extra }) as never
  const chats = [
    chat('a', 'Deploy agent'),
    chat('b', '', { firstMessage: 'deploy the docs' }),
    chat('c', 'Review', { linkedResources: [{ title: 'Fix deploy race' }] }),
    chat('d', 'Deploy room', { kind: 'channel' }),
    chat('e', 'Deploy here'),
  ]

  assert.deepEqual(
    matchSessions(chats, 'DEPLOY', 'e').map((s: { sessionId: string }) => s.sessionId),
    ['a', 'b', 'c'],
  )
  assert.equal(matchSessions(chats, '', undefined, 2).length, 2)
})

test('models match partially by display name, value or provider, case-insensitively', () => {
  const models = [
    { value: 'anthropic/claude-sonnet-5', label: 'Claude Sonnet 5', provider: 'Anthropic' },
    { value: 'openai/gpt-5', label: 'GPT-5', provider: 'OpenAI' },
    { value: 'anthropic/claude-opus-5-5', label: 'Claude Opus 5.5', provider: 'Anthropic' },
  ]

  assert.deepEqual(
    matchModels(models, 'SON').map((model) => model.label),
    ['Claude Sonnet 5'],
  )
  assert.deepEqual(
    matchModels(models, 'openai').map((model) => model.label),
    ['GPT-5'],
  )
  assert.equal(matchModels(models, '', 2).length, 2)
  assert.deepEqual(matchModels(models, 'missing'), [])
})

test('a query keeps going after a space, for a full name, and stops at a line or a new @', () => {
  assert.equal(mentionQuery('oi @Maria Si'), 'Maria Si')
  assert.equal(mentionQuery('oi @Maria '), 'Maria ')
  assert.equal(mentionQuery("@Pan's Engineer"), "Pan's Engineer")
  assert.equal(mentionQuery('oi @Maria\u00a0Silva'), 'Maria\u00a0Silva')
  assert.equal(mentionQuery('oi @Maria @Jo'), 'Jo')
  assert.equal(mentionQuery('email @ana de ana@example.test'), null)
  assert.equal(mentionQuery('oi @ tudo'), null)
  assert.equal(mentionQuery('@Maria\nSilva'), null)
  assert.equal(mentionQuery(`@${'a'.repeat(61)}`), null)
})

test('a surname or a full name narrows people, with or without accents', () => {
  const members = [
    member('ms', 'Maria Silva', 'ms@example.test'),
    member('mz', 'Maria Souza', 'mz@example.test'),
    member('ja', 'João Antônio Pereira', 'ja@example.test'),
  ]
  const ids = (query: string) => matchMembers(members, query).map((m) => m.id)

  assert.deepEqual(ids('silva'), ['ms'])
  assert.deepEqual(ids('Maria '), ['ms', 'mz'])
  assert.deepEqual(ids('maria\u00a0so'), ['mz'])
  assert.deepEqual(ids('joao antonio'), ['ja'])
  assert.deepEqual(ids('Antônio Per'), ['ja'])
  assert.deepEqual(ids('MZ@EXAMPLE.TEST'), ['mz'])
})

test('ordinary text after a mention matches nothing', () => {
  const members = [member('a', 'Ana Silva', 'ana@example.test')]

  for (const query of ['Ana, tudo bem', 'ana. ', 'ana tudo bem?', 'na Silva', 'ana@ex ample'])
    assert.deepEqual(matchMembers(members, query), [], query)
  const task = { sessionId: 't', title: '', firstMessage: 'revisar o texto da Ana' } as never

  assert.equal(matchSessions([task], 'o texto').length, 1)
  assert.equal(matchSessions([task], 'ana tudo').length, 0)
})

test('a full model name, computer or Bot narrows too', () => {
  const models = [
    { value: 'anthropic/claude-sonnet-5', label: 'Claude Sonnet 5', provider: 'Anthropic' },
  ]
  const devices = [{ deviceId: 'd1', label: "Ann's MacBook Pro", platform: 'darwin' }]
  const bots = [{ sessionId: 'b', title: "Pan's Nuphos Engineer" }] as never

  assert.equal(matchModels(models, 'claude son').length, 1)
  assert.equal(matchDevices(devices, 'macbook pro').length, 1)
  assert.equal(matchSessions(bots, "pan's nuphos eng").length, 1)
})
