import { expect, test } from 'bun:test'

import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'

import { coordinatorRole } from './role'
import { leaderTools, specialistTools } from './tools'

const ctx = { teamId: 'team', userId: 'owner', sessionId: 'session', locale: 'pt-BR' }
const row = {
  ...ctx,
  title: 'BERGA',
  createdAt: new Date(),
  lastActiveAt: new Date(),
  messageCount: 0,
  firstMessage: '',
}

test('a title grants no privileges and a nested task gets no handoff tool', () => {
  expect(coordinatorRole(row, ctx)).toBeUndefined()
  const bot = { ...row, avatar: 'bot' }

  expect(coordinatorRole(bot, ctx)).toBe('specialist')
  expect(coordinatorRole({ ...bot, parentSessionId: 'parent' }, ctx)).toBeUndefined()
  expect(coordinatorRole(bot, { ...ctx, userId: 'other' })).toBeUndefined()
  expect(coordinatorRole(bot, { ...ctx, teamId: 'other' })).toBeUndefined()
  expect(coordinatorRole({ ...row, metadata: { source: 'agent.berga' } }, ctx)).toBe('leader')
})

test('coordinator MCP offers and handles exactly the same six tools', async () => {
  const { surface, tools } = await nuphosToolsMcp({ ...ctx, bergaRole: 'leader' })
  const names = [
    'berga_delegate',
    'berga_overview',
    'berga_propose_bot',
    'berga_stop',
    'list_agent_runtimes',
    'request_user_decision',
  ]

  expect(Object.keys(tools).sort((a, b) => a.localeCompare(b))).toEqual(names)
  expect(
    surface.toolDefinitions
      .map((d) => (d as { name: string }).name)
      .sort((a, b) => a.localeCompare(b)),
  ).toEqual(names)
  expect(surface.instructions).not.toContain('create_thread')
})

test('no active private turn, no disclosure or write. Specialist can only suggest a handoff', async () => {
  const leader = mergeToolHandlers(leaderTools(), ctx)
  const bot = mergeToolHandlers(specialistTools(), ctx)

  expect(Object.keys(bot).sort((a, b) => a.localeCompare(b))).toEqual([
    'berga_consult',
    'berga_directory',
  ])
  expect((await leader.berga_overview!({})).isError).toBe(true)
  expect((await bot.berga_directory!({})).isError).toBe(true)
  const result = await leader.berga_propose_bot!({
    name: 'Inbox',
    role: 'Sort mail',
    allCredentials: true,
  })

  expect(JSON.stringify(result.content)).toContain('Invalid arguments')
  const unattended = mergeToolHandlers(leaderTools(), {
    ...ctx,
    turnKey: 'key',
    turnOrigin: 'trigger',
  })

  expect((await unattended.berga_stop!({ requestId: 'id' })).isError).toBe(true)
})

test('a decision cannot request a secret or wake an unrelated session', async () => {
  const { tools } = await nuphosToolsMcp({ ...ctx, bergaRole: 'leader' })

  for (const blocked of [{ category: 'credential' }, { about: ['private'] }, { device: 'host' }]) {
    const result = await tools.request_user_decision!({
      label: 'Ask',
      category: 'approval',
      question: 'Continue?',
      body: 'Review',
      ...blocked,
    })

    expect(JSON.stringify(result.content)).toContain('ordinary decision')
  }
})
