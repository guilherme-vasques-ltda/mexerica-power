import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseBotToolsOffer, readBotTools, readBotToolsOffer, saveBotTools } from './client.ts'

import type { WhatsappRequest } from '../whatsapp/client.ts'

/** routes.ts transcriptionCapabilities on a server with the bot tools and translation. */
const OFFER = {
  transcription: {
    version: 1,
    media: ['audio', 'video'],
    contacts: ['marked', 'all'],
    defaults: { audio: false, video: false, contacts: 'marked' },
    managed: true,
    botTools: 1,
  },
  translation: { version: 1, managed: true, maxChars: 20000 },
}

const refusal = (status: number) => Object.assign(new Error('refused'), { status })

function server(answer: (method: string, path: string, body?: unknown) => unknown) {
  const calls: { method: string; path: string; body?: unknown }[] = []
  const request: WhatsappRequest = async (method, path, body) => {
    calls.push({ method, path, body })

    return answer(method, path, body)
  }

  return { calls, request }
}

test('a server that announces the bot tools shows the card, with translation when it translates', async () => {
  const { calls, request } = server(() => OFFER)

  assert.deepEqual(await readBotToolsOffer(request), { translation: true })
  assert.deepEqual(calls, [
    { method: 'GET', path: '/agent/mexerica-transcription/capabilities', body: undefined },
  ])
  assert.deepEqual(parseBotToolsOffer({ transcription: OFFER.transcription }), {
    translation: false,
  })
})

test('an older server, transcription off or a failed read hides the card', async () => {
  const { transcription } = OFFER
  const { botTools: _gone, ...older } = transcription

  assert.equal(parseBotToolsOffer({ transcription: older }), null)
  assert.equal(parseBotToolsOffer({}), null)
  assert.equal(parseBotToolsOffer({ transcription: { ...transcription, botTools: 2 } }), null)
  assert.equal(parseBotToolsOffer({ transcription: { ...transcription, version: 2 } }), null)
  assert.equal(await readBotToolsOffer(server(() => Promise.reject(refusal(404))).request), null)
})

test('reads the bot tools, and a 404 reads as no card', async () => {
  const { calls, request } = server(() => ({ tools: { transcription: true, translation: false } }))

  assert.deepEqual(await readBotTools(request, 'bot_1'), {
    transcription: true,
    translation: false,
  })
  assert.deepEqual(calls, [
    { method: 'GET', path: '/agent/mexerica-transcription/bots/bot_1/tools', body: undefined },
  ])
  assert.equal(
    await readBotTools(server(() => Promise.reject(refusal(404))).request, 'bot_1'),
    null,
  )
  await assert.rejects(readBotTools(server(() => Promise.reject(refusal(500))).request, 'bot_1'))
  await assert.rejects(
    readBotTools(server(() => ({ tools: { transcription: true } })).request, 'bot_1'),
  )
})

test('a save always sends both switches and nothing else', async () => {
  const { calls, request } = server(() => ({ tools: { transcription: true, translation: false } }))
  const extra = { transcription: true, translation: true, other: 1 } as never

  assert.deepEqual(await saveBotTools(request, 'bot_1', extra), {
    transcription: true,
    translation: false,
  })
  assert.deepEqual(calls, [
    {
      method: 'PUT',
      path: '/agent/mexerica-transcription/bots/bot_1/tools',
      body: { transcription: true, translation: true },
    },
  ])
  await assert.rejects(saveBotTools(request, 'bot_1', { transcription: true } as never))
  await assert.rejects(saveBotTools(request, '../x', { transcription: true, translation: true }))
  assert.equal(calls.length, 1)
})
