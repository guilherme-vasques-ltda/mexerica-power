import { afterEach, expect, test } from 'bun:test'

import { MexericaApiError, MexericaClient } from '../src/api/mexerica-client'
import { compactCommand, compactConversation } from '../src/mexerica/compact'
import { setLocale } from '../src/shared/i18n'

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
  setLocale('pt-BR')
})

test('only a message that starts with the command is one', () => {
  expect(compactCommand('/compact')).toBe('alone')
  expect(compactCommand('  /COMPACT \n')).toBe('alone')
  expect(compactCommand('/compact keep the plan')).toBe('mixed')
  expect(compactCommand('/compact', 1)).toBe('mixed')
  for (const text of ['', '/comp', '/compactar', 'use /compact'])
    expect(compactCommand(text)).toBeNull()
})

test('it asks the compaction route and reads the answer after the blanks', async () => {
  setLocale('en')
  const asked: string[] = []

  globalThis.fetch = ((url: string, init: RequestInit) => {
    asked.push(`${init.method} ${url}`)

    return Promise.resolve(
      new Response('   {"results":[{"sessionId":"s 1","result":"compacted"}]}'),
    )
  }) as unknown as typeof fetch

  expect(await compactConversation(new MexericaClient('https://x.test', 'k'), 's 1', 't1')).toBe(
    'Conversation compacted. Your messages are unchanged.',
  )
  expect(asked).toEqual(['POST https://x.test/agent/conversations/s%201/compact?teamId=t1'])
})

test('every ending has its own words, and a group names each Bot', async () => {
  setLocale('en')
  const answer = (...results: { title?: string; result: string }[]) =>
    compactConversation(
      {
        compactConversation: async () => ({
          results: results.map((r) => ({ sessionId: 's', ...r })),
        }),
      },
      's',
      't',
    )
  const endings = ['compacted', 'renewed', 'nothing', 'busy', 'offline', 'unconfirmed', 'failed']
  const texts = await Promise.all(endings.map((result) => answer({ result })))

  expect(new Set(texts).size).toBe(endings.length)
  expect(texts.filter((text) => text.includes('Conversation compacted'))).toHaveLength(1)
  expect(await answer()).toBe('Could not compact the conversation. Try again.')
  expect(
    await answer({ title: 'Nina', result: 'compacted' }, { title: 'Ada', result: 'busy' }),
  ).toBe(
    'Nina: Conversation compacted. Your messages are unchanged.\nAda: The AI is busy or waiting for you. Try again when it finishes.',
  )
})

test('a refusal says why', async () => {
  setLocale('en')
  const refused = (error: Error) =>
    compactConversation({ compactConversation: () => Promise.reject(error) }, 's', 't')
  const code = (value: string) => refused(new MexericaApiError(400, 'raw', value))

  expect(await code('conversation_not_found')).toBe('There is nothing to compact yet.')
  expect(await code('compaction_no_session')).toBe('No AI answers in this chat.')
  expect(await code('compaction_not_owner')).toBe('Only the owner can compact this conversation.')
  expect(await code('route_not_found')).toBe('Update the server to compact conversations.')
  expect(await code('internal')).toBe('Could not compact the conversation. Try again.')
  expect(await refused(new TypeError('Failed to fetch'))).toBe(
    'Check your connection and try again.',
  )
})
