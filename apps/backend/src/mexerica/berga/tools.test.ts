import { randomUUID } from 'node:crypto'

import { expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'

import { PERSONAL_AREA_TOOLS } from '../personal-areas-tools'

import { withBergaFullAccess } from './full-access-test-support'
import { bergaInstructions, withoutQuestionIds } from './prompt'
import * as turn from './private-turn'
import { coordinatorRole } from './role'
import { leaderTools, specialistTools, withoutRequestId } from './tools'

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

const coordinator = () =>
  withBergaFullAccess(false, () => nuphosToolsMcp({ ...ctx, bergaRole: 'leader' }))

test('both Berga roles describe only available method checks and require an explicit choice', async () => {
  const previous = config.mexericaBergaRequiredMethod

  try {
    for (const enabled of [true, false]) {
      Object.assign(config, { mexericaBergaRequiredMethod: enabled })
      const { tools, surface } = await coordinator()

      expect('berga_method' in tools).toBe(enabled)
      expect(
        surface.toolDefinitions.some(
          (definition) => (definition as { name: string }).name === 'berga_method',
        ),
      ).toBe(enabled)
      for (const full of [true, false]) {
        const instructions = bergaInstructions(full)

        expect(instructions.includes('berga_method')).toBe(enabled)
        if (enabled) {
          expect(instructions).toContain('Never substitute a method or account')
          expect(instructions).toContain('only after the owner explicitly agrees to that version')
        }
      }
    }
  } finally {
    Object.assign(config, { mexericaBergaRequiredMethod: previous })
  }
})

test('with full access off, the coordinator MCP offers and handles the coordination tools, loops and docs included, and the person’s own areas only', async () => {
  const { surface, tools } = await coordinator()
  const coordination = [
    'berga_bots',
    'berga_delegate',
    'berga_director_lessons',
    'berga_director_settings',
    'berga_disk_space',
    'berga_method',
    'berga_overview',
    'berga_propose_bot',
    'berga_propose_loop_action',
    'berga_stop',
    'berga_tower',
    'list_agent_runtimes',
    'loop_list',
    'loop_report',
    'loop_resolve',
    'loop_schedule',
    'mexerica_docs',
    'one_time_check_propose',
    'request_user_decision',
    'use_saved_answer',
    'workflow_list',
    'workflow_save_draft',
    'workflow_stage_report',
    'workflow_start',
  ]
  const own = new Set([
    ...Object.keys(PERSONAL_AREA_TOOLS),
    'save_memory',
    'memory_get',
    'read_automation_agenda',
  ])
  const handled = Object.keys(tools).sort((a, b) => a.localeCompare(b))
  const offered = surface.toolDefinitions
    .map((d) => (d as { name: string }).name)
    .sort((a, b) => a.localeCompare(b))

  expect(offered).toContain('read_automation_agenda')
  expect((await tools.read_automation_agenda!({})).isError).toBe(true)
  expect(offered).toEqual(handled)
  expect(handled.filter((name) => !own.has(name))).toEqual(coordination)
  expect(surface.instructions).not.toContain('create_thread')
})

const loadedUpFront = (definitions: readonly unknown[]) =>
  definitions
    .filter((d) => (d as { _meta?: Record<string, unknown> })._meta?.['anthropic/alwaysLoad'])
    .map((d) => (d as { name: string }).name)

test('the coordinator’s decision card is loaded up front only while MEXERICA_BERGA_ALWAYS_LOADED is on (MEP-1020)', async () => {
  expect(config.mexericaBergaAlwaysLoaded).toBe(true)
  const on = await coordinator()

  expect(loadedUpFront(on.surface.toolDefinitions)).toEqual(['request_user_decision'])
  Object.assign(config, { mexericaBergaAlwaysLoaded: false })
  const off = await coordinator().finally(() =>
    Object.assign(config, { mexericaBergaAlwaysLoaded: true }),
  )
  const handled = (tools: object) => Object.keys(tools).sort((a, b) => a.localeCompare(b))

  expect(loadedUpFront(off.surface.toolDefinitions)).toEqual([])
  expect(handled(off.tools)).toEqual(handled(on.tools))
})

test('no active private turn, no disclosure or write. Specialist can read the manual and suggest a handoff', async () => {
  const leader = mergeToolHandlers(leaderTools(), ctx)
  const bot = mergeToolHandlers(specialistTools(), ctx)

  expect(Object.keys(bot).sort((a, b) => a.localeCompare(b))).toEqual([
    'berga_consult',
    'berga_directory',
    'mexerica_docs',
  ])
  expect((await leader.berga_overview!({})).isError).toBe(true)
  expect((await bot.mexerica_docs!({ gmailSetup: true })).isError).toBe(true)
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

test('a coordinator decision cannot request a secret or wake an unrelated session', async () => {
  const { tools } = await coordinator()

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

test('the coordinator may open the Vault card by a secret’s name, and only with one', async () => {
  const { tools } = await coordinator()
  const ask = (extra: Record<string, unknown>) =>
    tools.request_user_decision!({
      label: 'Ask',
      category: 'credential',
      question: 'Your Boat key',
      body: 'Saved to your Vault, never shown here.',
      ...extra,
    })

  expect(JSON.stringify((await ask({ secretName: 'BOAT_API_KEY' })).content)).not.toContain(
    'ordinary decision',
  )
  for (const blocked of [{}, { secretName: 'not a name' }, { secretName: 'X', fields: [] }])
    expect(JSON.stringify((await ask(blocked)).content)).toContain('ordinary decision')
  for (const full of [true, false])
    expect(bergaInstructions(full)).toContain('category `credential` with `secretName`')
})

test('the decision card’s own id never reaches the coordinator, and an error passes as it is', async () => {
  const { toolError, toolResult } = await import('@/lib/mcp/protocol')
  const asked = toolResult({
    category: 'approval',
    question: 'Send the offer?',
    requestId: 'nuphos-0b8c1f4e-0000-4000-8000-000000000000',
  })
  const stripped = withoutRequestId(asked)

  expect(stripped.structuredContent).toEqual({ category: 'approval', question: 'Send the offer?' })
  expect(JSON.stringify(stripped)).not.toContain('nuphos-')
  const failed = toolError('A private owner turn is required.')

  expect(withoutRequestId(failed)).toBe(failed)
})

test('the notice that a question was answered reaches BERGA without the question’s internal id', async () => {
  const { answerNotice } = await import('@/lib/agent/decision-answer')
  const request = {
    id: 'nuphos-0b8c1f4e-0000-4000-8000-000000000000',
    category: 'approval',
    question: 'Send the offer?',
    askedAt: new Date(),
    status: 'open',
  } as Parameters<typeof answerNotice>[0]
  const who = { displayName: 'Maria', owner: true }
  const stored = answerNotice(request, { text: 'Yes' } as Parameters<typeof answerNotice>[1], who)
  const asker = { sessionId: 'session-1', title: 'Sales' }
  const about = answerNotice(
    request,
    { text: 'Yes' } as Parameters<typeof answerNotice>[1],
    who,
    asker,
  )

  expect(stored).toContain('requestId nuphos-0b8c1f4e')
  for (const notice of [stored, about]) {
    const read = withoutQuestionIds(notice)

    expect(read).not.toContain('nuphos-')
    expect(read).not.toContain('requestId')
    expect(read).toContain('Question: Send the offer?')
  }
  expect(withoutQuestionIds(stored).split('\n')[0]).toBe('Your question was answered.')
})

test('the coordinator carries the product core and does the person’s own simple things itself', async () => {
  const { bergaCorePrompt } = await import('../agent-prompt/core-berga')
  const role = bergaInstructions(false)

  if (bergaCorePrompt()) expect(role).toContain(bergaCorePrompt())
  expect(role).not.toContain('\n\n\n\n')
  for (const name of ['personal_task_create', 'personal_tasks_list', 'save_memory', 'memory_get'])
    expect(role).toContain(name)
  expect(role).toContain('never a Bot')
})

test('with full access, long work is delegated at once and the chat stays free', () => {
  const full = bergaInstructions(true)

  for (const rule of [
    'one or two short tool calls',
    'without investigating it first',
    'more than a minute or two',
    'Independent steps go in the same `berga_delegate` call',
    'answer in one or two lines',
    'end the turn without waiting for the result',
    'say a step is done only when its outcome is `done`',
    'stop the old request with `berga_stop`',
    'do it yourself after saying it will take a while',
    'Never delegate something trivial',
  ]) {
    expect(full).toContain(rule)
    expect(bergaInstructions(false)).not.toContain(rule)
  }
})

test('the role follows the switch: full access does the work, the coordinator delegates it', async () => {
  const full = await withBergaFullAccess(true, () => bergaInstructions())
  const roleWhenOff = await withBergaFullAccess(false, () => bergaInstructions())

  expect(full).toBe(bergaInstructions(true))
  expect(roleWhenOff).toBe(bergaInstructions(false))
  expect(full).toContain('Quick work you do yourself, at once')
  expect(full).toContain('Long work you delegate with `berga_delegate` right away')
  expect(full).toContain('approval card')
  expect(full).toContain('You never run in Full Access')
  expect(full).not.toContain('You do not do technical work yourself')
  expect(roleWhenOff).toContain('You do not do technical work yourself')
  for (const rule of ['Authority.', 'Truthfulness.', 'Names, never ids.', 'give you Full Access']) {
    expect(full).toContain(rule)
    expect(roleWhenOff).toContain(rule)
  }
})

test('no deadline delegation from a nonhuman or nested turn, even with a valid owner request id', async () => {
  const actor = {
    ...ctx,
    turnKey: 'turn',
    ownerRequestId: 'request',
    bergaRole: 'leader' as const,
    turnOrigin: 'user' as const,
    turnHuman: true,
  }
  const audience = spyOn(turn, 'privateTurn').mockResolvedValue(true)
  const projectDeadline = { projectId: randomUUID(), decisionId: randomUUID(), version: 1 }
  const args = {
    steps: ['page', 'mail'].map((botId) => ({
      botId,
      title: botId,
      prompt: 'Review',
      projectDeadline,
    })),
  }
  const module = leaderTools().find((t) => 'berga_delegate' in t.handlers(actor))!

  try {
    for (const caller of [
      { turnHuman: false },
      { callerTurnKey: 'previous' },
      { callerTurnOrigin: 'trigger' as const },
      { conversationOwnerUserId: 'other' },
    ]) {
      const response = await module.handlers({ ...actor, ...caller }).berga_delegate!(args)

      expect(response).toMatchObject({ isError: true })
      expect(JSON.stringify(response)).toContain('Ask Berga in a private turn.')
    }
  } finally {
    audience.mockRestore()
  }
})
