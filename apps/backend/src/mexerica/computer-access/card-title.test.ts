// MEP-2099: these cards came from the server titled in English whatever the person's language.
import { afterAll, expect, spyOn, test } from 'bun:test'

import * as pushCopy from '../push-copy'

import { SUPPORTED_LANGUAGES } from '../error-copy'
import { approveAppForComputerUse } from '@/lib/claude-code-preview/preview-tools/local-cua-approval'

import { askAccessCard } from './access-card'
import { cardTitle } from './card-title'

import type { AppApprovalDeps } from '@/lib/claude-code-preview/preview-tools/local-cua-approval'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const saved = spyOn(pushCopy, 'accountLanguage')

afterAll(() => saved.mockRestore())

const ctx = {
  userId: 'teammate',
  conversationOwnerUserId: 'owner',
  sessionId: 's1',
  teamId: 't1',
  locale: 'en',
} as PreviewToolContext
const decided = {
  status: 'decided' as const,
  decision: { payload: { decision: 'approved' }, resolvedAt: 0 },
}

test('the access card is worded for the person who answers it, on the screen and in a call', async () => {
  saved.mockImplementation(async (userId) => (userId === 'teammate' ? 'pt-BR' : 'de'))
  const frames: Record<string, unknown>[] = []
  const waits: unknown[] = []

  await askAccessCard(
    { ctx, deviceId: 'mac', kind: 'terminal', label: 'MacBook $& {computer}' },
    {
      publish: async (_ctx, frame) => {
        frames.push(frame)
      },
      register: async (wait) => waits.push(wait),
      awaitDecision: async () => decided,
      timeoutMs: 1_000,
    },
  )
  const title = 'Usar o terminal em MacBook $& {computer}'

  expect(frames[0]).toMatchObject({
    toolName: 'local_terminal',
    input: { title, deviceId: 'mac', access: 'terminal' },
  })
  expect(waits).toEqual([expect.objectContaining({ userId: 'teammate', toolCall: { title } })])
})

test('the screen control card is too, and still says what the computer asked', async () => {
  saved.mockResolvedValue('pt-BR')
  const frames: Record<string, unknown>[] = []
  const waits: unknown[] = []
  const deps: AppApprovalDeps = {
    bypass: async () => false,
    publish: async (_ctx, frame) => {
      frames.push(frame)
    },
    register: async (wait) => {
      waits.push(wait)

      return { ...wait, waitId: wait.waitId ?? 'w', createdAt: 0 }
    },
    await: async () => decided,
    timeoutMs: 1_000,
    ownerBotChat: async () => false,
  }

  expect(await approveAppForComputerUse(ctx, { message: 'Use Finder?', meta: {} }, deps)).toBe(true)
  expect(frames[0]?.input).toEqual({ title: 'Controlar a tela' })
  expect(waits).toEqual([expect.objectContaining({ toolCall: { title: 'Use Finder?' } })])
})

/** Desktop puts a title inside a sentence and a button with its first capital lowered (approval-copy.ts). */
const inSentence = (title: string) =>
  title.replace(/^\p{Lu}(?=\p{Ll})/u, (first) => first.toLocaleLowerCase())

test.each([...SUPPORTED_LANGUAGES])('%s names the computer as it is called', (language) => {
  for (const title of ['seeScreen', 'operateApps', 'terminal'] as const) {
    const text = inSentence(cardTitle(title, language, 'MacBook da Ana'))

    expect(text).toContain('MacBook da Ana')
    expect(text).not.toContain('{')
  }
})

test('a German title keeps its noun in capitals inside a sentence', () => {
  for (const title of [
    'screen',
    'browser',
    'meeting',
    'action',
    'seeScreen',
    'operateApps',
    'terminal',
  ] as const)
    expect(inSentence(cardTitle(title, 'de', 'Mac'))).toMatch(/^die \p{Lu}/u)
})
