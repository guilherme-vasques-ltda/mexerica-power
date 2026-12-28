import '@/routes/agent'

import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import * as systemPrompt from '@/lib/agent/system-prompt'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { ENGINE } from '@/mexerica/engine/report'
import { brandSystemPrompt } from '@/mexerica/model-brand'

import { agentCorePrompt } from '.'

const memory = portabilityDb()

useDb({ db: () => memory })

const { buildPreviewSystemPrompt } = await import('@/lib/claude-code-preview/preview-prompt')
const { instructionsUpdate, loadInstructionsBlock } = await import('@/lib/instructions/prompt')

const TEAM = new ObjectId().toHexString()
const MARKER = '[Mexerica chat v1]\n'

memory.rows('agent_conversations').push(
  { sessionId: 'chat', userId: 'owner', teamId: TEAM, title: 'Conversa' },
  { sessionId: 'bot', userId: 'owner', teamId: TEAM, title: 'Lia', avatar: 'a' },
  {
    sessionId: 'task',
    userId: 'owner',
    teamId: TEAM,
    title: 'Relatório',
    parentSessionId: 'bot',
    metadata: { source: 'agent.thread' },
  },
)

const previous = config.mexericaAgentCorePrompt

const realTemplate = systemPrompt.loadTemplate
const loadTemplate = spyOn(systemPrompt, 'loadTemplate')

afterEach(() => {
  loadTemplate.mockImplementation(realTemplate)
})

afterAll(() => {
  config.mexericaAgentCorePrompt = previous
  loadTemplate.mockRestore()
})

/** Serves `core` in place of the Engine core file, leaving every other template as it is. */
function engineCoreReads(core: () => string) {
  loadTemplate.mockImplementation((file, dir) =>
    file === 'core-engine.md' ? core() : realTemplate(file, dir),
  )
}

async function engine(sessionId: string, corePrompt: boolean) {
  config.mexericaAgentCorePrompt = corePrompt

  return buildPreviewSystemPrompt({
    userId: 'owner',
    teamId: TEAM,
    sessionId,
    locale: 'pt-BR',
    provider: ENGINE,
  })
}

const blockOf = async (sessionId: string) =>
  (await loadInstructionsBlock(TEAM, 'owner', sessionId, undefined, true)) ?? ''

const botDigest = (): unknown =>
  memory.rows('agent_conversations').find((row) => row.sessionId === 'bot')?.instructionsDigest

describe('an Engine conversation with the core prompt on', () => {
  test('a Bot reads the chat marker, then the core, then its chat-only identity', async () => {
    config.mexericaAgentCorePrompt = true
    const core = agentCorePrompt()
    const block = await blockOf('bot')
    const text = await engine('bot', true)

    expect(core.startsWith('Mexerica is a workspace')).toBe(true)
    expect(text).toBe(`${MARKER}${core}\n\n${block}`)
    expect(text).toContain('Your actions here are the only ones you have.')
    expect(core.slice(core.indexOf('# Truth'))).toContain('exact requested format')
    expect(block).toContain('<nuphos_bot_identity>')
    expect(block).not.toContain('create_thread')
    expect(block).not.toContain('Delegate work by default')
  })

  test('a Task and a plain chat read the core the same way', async () => {
    const core = agentCorePrompt()
    const block = await blockOf('task')

    expect(block).not.toContain('report_task')
    expect(await engine('task', true)).toBe(`${MARKER}${core}\n\n${block}`)
    const chat = await engine('chat', true)

    expect(chat).toBe(`${MARKER}${core}\n\n${await blockOf('chat')}`)
    expect(chat).toContain('<nuphos_response_style>')
    expect(block).toContain('<nuphos_response_style>')
  })

  test('the Engine core names none of the tools and places it lacks', () => {
    config.mexericaAgentCorePrompt = true
    const core = agentCorePrompt()

    for (const absent of ['create_thread', 'report_task', 'secretName', 'artifact', 'sandbox'])
      expect(core).not.toContain(absent)
  })

  test('an unreadable core leaves the marker and the instructions, as before', async () => {
    const block = await blockOf('bot')

    engineCoreReads(() => {
      throw new Error('unreadable')
    })
    expect(block).toBeTruthy()
    expect(await engine('bot', true)).toBe(`${MARKER}${block}`)
  })

  test('names no other product outside block tags and code names', async () => {
    for (const sessionId of ['chat', 'bot', 'task']) {
      const text = brandSystemPrompt(await engine(sessionId, true))

      expect(text.replaceAll(/<\/?nuphos_[a-z_]+>|`[^`\n]*`/gu, '')).not.toMatch(/nuphos|zeabur/iu)
    }
  })
})

test('with the core prompt off, the Engine still reads only its own instructions', async () => {
  for (const sessionId of ['chat', 'bot', 'task']) {
    config.mexericaAgentCorePrompt = false
    const block = await loadInstructionsBlock(TEAM, 'owner', sessionId, undefined, true)

    expect(await engine(sessionId, false)).toBe(`${MARKER}${block ?? ''}`)
  }
  expect(agentCorePrompt()).toBe('')
})

test('a different core leaves a Bot’s digest alone, so an open session hears no update', async () => {
  config.mexericaAgentCorePrompt = true
  let core = 'First core.'

  engineCoreReads(() => core)
  await (await instructionsUpdate(TEAM, 'owner', 'bot', true)).given()
  const before = botDigest()
  const first = await engine('bot', true)

  core = 'Second core.'
  const update = await instructionsUpdate(TEAM, 'owner', 'bot', false)

  await update.given()
  expect(before).toBeTruthy()
  expect(await engine('bot', true)).not.toBe(first)
  expect(update.text).toBe('')
  expect(botDigest()).toBe(before)
})
