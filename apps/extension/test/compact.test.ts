import { afterEach, expect, test } from 'bun:test'

import { MexericaApiError, MexericaClient } from '../src/api/mexerica-client'
import { compactCommand, compactConversation } from '../src/mexerica/compact'
import { setLocale } from '../src/shared/i18n'

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
  setLocale('pt-BR')
})

const never = () => Promise.reject(new Error('asked'))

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

  expect(
    await compactConversation(new MexericaClient('https://x.test', 'k'), 's 1', 't1', never),
  ).toBe('Conversation compacted. Your messages are unchanged.')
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
      never,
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

test('a new session starts only with a yes, sent back with the proof of the question', async () => {
  setLocale('en')
  const sent: (string[] | undefined)[] = []
  const client = {
    compactConversation: async (_session: string, _team: string, renew?: string[]) => {
      sent.push(renew)

      return {
        results: renew
          ? [{ sessionId: 'b', title: 'Ada', result: 'renewed' }]
          : [
              { sessionId: 'a', title: 'Nina', result: 'compacted' },
              { sessionId: 'b', title: 'Ada', result: 'confirm', renewal: 'signed' },
            ],
      }
    },
  }
  const asked: string[][] = []
  const run = (yes: boolean) =>
    compactConversation(client, 's', 't', async (names) => {
      asked.push(names)

      return yes
    })

  expect(await run(false)).toBe(
    'Nina: Conversation compacted. Your messages are unchanged.\nNothing changed. The conversation was not compacted.',
  )
  expect(sent).toEqual([undefined])
  expect(await run(true)).toContain('Ada: The AI started a new session')
  expect(sent).toEqual([undefined, undefined, ['signed']])
  expect(asked).toEqual([['Ada'], ['Ada']])
})

test('a refusal says why', async () => {
  setLocale('en')
  const refused = (error: Error) =>
    compactConversation({ compactConversation: () => Promise.reject(error) }, 's', 't', never)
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
