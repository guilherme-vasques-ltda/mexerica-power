import '@/routes/agent'

import { afterAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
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

afterAll(() => {
  config.mexericaAgentCorePrompt = previous
})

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

describe('an Engine conversation with the core prompt on', () => {
  test('reads the chat marker, then the core, then its instructions and role', async () => {
    config.mexericaAgentCorePrompt = true
    const core = agentCorePrompt()

    expect(core.startsWith('You are the Mexerica Agent.')).toBe(true)
    for (const [sessionId, blocks] of [
      ['bot', ['<nuphos_bot_identity>', '<nuphos_bot_role>']],
      ['task', ['<nuphos_task_reporting>', '<nuphos_task_role>']],
    ] as const) {
      const text = await engine(sessionId, true)
      const after = text.slice(MARKER.length + core.length)
      const at = blocks.map((block) => after.indexOf(block))

      expect(text.startsWith(`${MARKER}${core}\n\n`)).toBe(true)
      expect(at[0]).toBeGreaterThan(0)
      expect(at[1]).toBeGreaterThan(at[0] ?? 0)
    }
    expect(await engine('chat', true)).toBe(`${MARKER}${core}`)
  })

  test('names no other product outside block tags and code names', async () => {
    for (const sessionId of ['chat', 'bot', 'task']) {
      const text = brandSystemPrompt(await engine(sessionId, true))

      expect(text.replaceAll(/<\/?nuphos_[a-z_]+>|`[^`\n]*`/gu, '')).not.toMatch(/nuphos|zeabur/iu)
    }
  })
})

test('with the core prompt off, an Engine conversation reads what it read before', async () => {
  for (const sessionId of ['chat', 'bot', 'task']) {
    config.mexericaAgentCorePrompt = false
    const block = await loadInstructionsBlock(TEAM, 'owner', sessionId)

    expect(await engine(sessionId, false)).toBe(`${MARKER}${block ?? ''}`)
  }
  expect(agentCorePrompt()).toBe('')
})

test('the core is not part of the instructions digest, so an open session hears no update', async () => {
  config.mexericaAgentCorePrompt = false
  await (await instructionsUpdate(TEAM, 'owner', 'chat', true)).given()

  expect(await engine('chat', true)).not.toBe(await engine('chat', false))
  config.mexericaAgentCorePrompt = true
  expect((await instructionsUpdate(TEAM, 'owner', 'chat', false)).text).toBe('')
})
