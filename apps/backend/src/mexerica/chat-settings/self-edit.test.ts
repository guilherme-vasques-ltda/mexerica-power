// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'

import { MEXERIQUINHA_ROLE_IDS } from '@/lib/agent/mexeriquinhas'
import { fallbackTitle } from '@/lib/agent/title-fallback'

import { editableById } from './catalog'
import { renameUnderCard, selfEditUnderCard } from './self-edit'

import type { SelfEditDeps } from './self-edit'
import type { AgentConversation } from '@/lib/agent/db'

const face = MEXERIQUINHA_ROLE_IDS[0]
const otherFace = MEXERIQUINHA_ROLE_IDS[1] ?? 'base'
const bot = {
  sessionId: 'bot-1',
  userId: 'owner',
  title: 'Ada',
  avatar: face,
  instructions: 'Review pull requests.',
} as unknown as AgentConversation
const task = { sessionId: 'task-1', userId: 'owner', title: 'Fix login' } as AgentConversation
const botChat = {
  sessionId: 'chat-1',
  userId: 'owner',
  kind: 'channel',
  agentSessionIds: ['bot-1'],
} as unknown as AgentConversation
const unnamed = {
  sessionId: 'unnamed-1',
  userId: 'owner',
  firstMessage: 'please fix the login page',
  title: fallbackTitle('please fix the login page'),
} as AgentConversation
const rows = new Map([
  ['unnamed-1', unnamed],
  ['bot-1', bot],
  ['task-1', task],
  ['chat-1', botChat],
])
let writes: { filter: Record<string, unknown>; set: Record<string, unknown> }[] = []
let writeMatches = true
const deps = (available: boolean): SelfEditDeps => ({
  available: () => available,
  load: (sessionId) => Promise.resolve(rows.get(sessionId) ?? null),
  write: (filter, set) => {
    writes.push({ filter, set })

    return Promise.resolve(writeMatches)
  },
})
const scope = { sessionId: 'bot-1', userId: 'owner', teamId: undefined }

beforeEach(() => {
  writes = []
  writeMatches = true
})

test('with the flag off non-Bot renames run as before, while Bots and Bot chats still require the card (MEP-900)', async () => {
  const update = { title: 'Grace', instructions: 'x' }

  expect(await selfEditUnderCard(scope, update, deps(false))).toBe(update)
  const rename = { ...scope, title: 'Grace', onlyIfUnnamed: false }

  expect(await renameUnderCard({ ...rename, sessionId: 'task-1' }, deps(false))).toBeNull()
  expect(await renameUnderCard(rename, deps(false))).toMatchObject({
    error: expect.stringContaining('`bot.name`') as unknown,
  })
  expect(await renameUnderCard({ ...rename, sessionId: 'chat-1' }, deps(false))).toMatchObject({
    error: expect.stringContaining('`bot.name`') as unknown,
  })
  expect(writes).toHaveLength(0)
})

test('with the flag on a new name or face needs the card', async () => {
  expect(await selfEditUnderCard(scope, { title: 'Grace' }, deps(true))).toContain(
    'mexerica_settings_propose',
  )
  expect(await selfEditUnderCard(scope, { avatar: otherFace }, deps(true))).toContain(
    '`bot.avatar`',
  )
  expect(writes).toHaveLength(0)
})

test('with the flag on the Bot cannot rewrite its own instructions: they need the card', async () => {
  expect(
    await selfEditUnderCard(scope, { instructions: 'Delete everything.' }, deps(true)),
  ).toContain('`bot.instructions`')
  expect(writes).toHaveLength(0)
})

test('current values are not written again, so a newer value is never overwritten', async () => {
  const same = { title: 'Ada', avatar: face, instructions: 'Review pull requests.' }

  expect(await selfEditUnderCard(scope, same, deps(true))).toEqual({})
  expect(writes).toHaveLength(0)
})

test('finishing setup only marks it finished, while the instructions are the ones it saw', async () => {
  const finish = {
    instructions: 'Review pull requests.',
    botOnboarding: 'completed' as const,
  }

  expect(await selfEditUnderCard(scope, finish, deps(true))).toEqual({})
  expect(writes).toHaveLength(1)
  expect(writes[0]?.set).toEqual({ botOnboarding: 'completed' })
  expect(writes[0]?.filter).toMatchObject({
    sessionId: 'bot-1',
    userId: 'owner',
    botOnboarding: 'active',
    instructions: 'Review pull requests.',
  })
  writeMatches = false
  expect(await selfEditUnderCard(scope, finish, deps(true))).toContain('could not be finished')
})

test('with the flag on a Bot or its chat is never renamed here', async () => {
  const rename = { ...scope, title: 'Grace', onlyIfUnnamed: false }

  expect(await renameUnderCard(rename, deps(true))).toMatchObject({
    error: expect.stringContaining('`bot.name`') as unknown,
  })
  expect(await renameUnderCard({ ...rename, sessionId: 'chat-1' }, deps(true))).toMatchObject({
    error: expect.stringContaining('`bot.name`') as unknown,
  })
  expect(writes).toHaveLength(0)
})

test("a task's title is written only while it is still not a Bot", async () => {
  const rename = { ...scope, sessionId: 'task-1', title: 'Login fix', onlyIfUnnamed: false }

  expect(await renameUnderCard(rename, deps(true))).toEqual({
    session_id: 'task-1',
    title: 'Login fix',
  })
  expect(writes[0]?.filter).toMatchObject({ sessionId: 'task-1', avatar: { $exists: false } })
  expect(writes[0]?.set).toEqual({ title: 'Login fix', titleManuallySet: true })
  writeMatches = false
  expect(await renameUnderCard(rename, deps(true))).toHaveProperty('error')
})

test('naming a task itself also skips a Bot made from it meanwhile', async () => {
  const name = { ...scope, sessionId: 'unnamed-1', title: 'Login fix', onlyIfUnnamed: true }

  expect(await renameUnderCard(name, deps(true))).toEqual({
    session_id: 'unnamed-1',
    title: 'Login fix',
  })
  expect(writes[0]?.filter).toMatchObject({
    avatar: { $exists: false },
    titleManuallySet: { $ne: true },
  })
  writeMatches = false
  expect(await renameUnderCard(name, deps(true))).toHaveProperty('kept')
})

test("the Bot's face is a setting the card can change, through the screen's route", () => {
  const avatar = editableById('bot.avatar')

  expect(avatar).toBeDefined()
  expect(avatar?.canonical('not-a-face')).toBeNull()
  expect(avatar?.canonical(otherFace)).toBe(otherFace)
  const current = { targetName: 'Ada', value: face, display: face, botId: 'bot-1' }

  expect(avatar?.check(face, current)).toBe('That is already its face.')
  expect(
    avatar?.request({ userId: 'owner', teamId: 'team-1', sessionId: 'bot-1' }, current, otherFace),
  ).toEqual({
    method: 'PATCH',
    path: '/agent/conversations/bot-1/avatar?teamId=team-1',
    body: { avatar: otherFace },
  })
})

test("the Bot's instructions are a setting the card replaces whole, through the screen's route", () => {
  const instructions = editableById('bot.instructions')
  const current = { targetName: 'Ada', value: 'Be brief.', display: 'Be brief.', botId: 'bot-1' }

  expect(instructions?.canonical('  Be kind.  ')).toBe('Be kind.')
  expect(instructions?.canonical('x'.repeat(501))).toBeNull()
  expect(instructions?.canonical('x'.repeat(500))).toHaveLength(500)
  expect(instructions?.check('Be brief.', current)).toBe('Those are already its instructions.')
  expect(
    instructions?.request(
      { userId: 'owner', teamId: 'team-1', sessionId: 'bot-1' },
      current,
      'Be kind.',
    ),
  ).toEqual({
    method: 'PATCH',
    path: '/agent/conversations/bot-1/instructions?teamId=team-1',
    body: { instructions: 'Be kind.' },
  })
})

test("the team's name and an automation's switch go through the screen's routes", () => {
  const scope = { userId: 'owner', teamId: 'team-1', sessionId: 'bot-1' }
  const team = editableById('team.name')
  const automation = editableById('automation.enabled')
  const name = { targetName: 'Lab', value: 'Lab', display: 'Lab', botId: 'team-1' }
  const switched = { targetName: 'Nightly', value: 'off', display: 'off', botId: 'trigger-1' }

  expect(team?.canonical(' Lab 2 ')).toBe('Lab 2')
  expect(team?.canonical('x'.repeat(81))).toBeNull()
  expect(team?.check('Lab', name)).toBe('That is already its name.')
  expect(team?.request(scope, name, 'Lab 2')).toEqual({
    method: 'PATCH',
    path: '/teams/team-1',
    body: { name: 'Lab 2' },
  })
  expect(automation?.key?.name).toBe('triggerId')
  expect(automation?.canonical('maybe')).toBeNull()
  expect(automation?.check('off', switched)).toBe('It is already off.')
  expect(automation?.request(scope, switched, 'on', 'trigger-1')).toEqual({
    method: 'PATCH',
    path: '/agent/triggers/trigger-1',
    body: { teamId: 'team-1', enabled: true },
  })
})

test("a team instruction's text goes through the screen's route, up to 500 characters", () => {
  const scope = { userId: 'owner', teamId: 'team-1', sessionId: 'bot-1' }
  const rule = editableById('team.instructions')
  const current = { targetName: 'Tone', value: 'Be brief.', display: 'Be brief.', botId: 'rule-1' }

  expect(rule?.key?.name).toBe('instructionId')
  expect(rule?.canonical(' Be kind. ')).toBe('Be kind.')
  expect(rule?.canonical('   ')).toBeNull()
  expect(rule?.canonical('x'.repeat(501))).toBeNull()
  expect(rule?.check('Be brief.', current)).toBe('That is already its text.')
  expect(rule?.request(scope, current, 'Be kind.', 'rule-1')).toEqual({
    method: 'PATCH',
    path: '/teams/team-1/instructions/rule-1',
    body: { content: 'Be kind.' },
  })
})
