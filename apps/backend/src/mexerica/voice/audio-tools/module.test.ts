import { describe, expect, test } from 'bun:test'

import { audioToolModuleWith } from './module'
import { BOT, MAKER, TEAMMATE, allTools, audioDeps, audioSettings, turnOf } from './test-doubles'

import type { ToolResult } from '@/lib/mcp/protocol'

const names = async (setup = audioDeps(), userId = MAKER, sessionId = BOT.sessionId) =>
  (await audioToolModuleWith(turnOf(userId, sessionId), setup.deps)).definitions.map(
    (tool) => (tool as { name: string }).name,
  )

const call = async (
  setup: ReturnType<typeof audioDeps>,
  tool: string,
  args: object,
  userId = MAKER,
) => {
  const module = await audioToolModuleWith(turnOf(userId), setup.deps)
  const handler = module.handlers(turnOf(userId))[tool]

  if (!handler) throw new Error(`no ${tool}`)

  return handler(args as Record<string, unknown>)
}
const text = (result: ToolResult) => (result.content[0] as { text: string }).text

describe('which Bots see the audio tools', () => {
  test('a Bot its maker let in sees the chosen tools and the guide', async () => {
    expect(await names()).toEqual([
      'voice_speech',
      'voice_sound_effect',
      'voice_clean_audio',
      'voice_audio_guide',
    ])
  })

  test('only the tools chosen, and the guide only with the skill', async () => {
    const setup = audioDeps()

    setup.choices.set(`${MAKER}:elevenlabs`, { ...allTools, tools: ['speech'], skill: false })
    expect(await names(setup)).toEqual(['voice_speech'])
  })

  test('a Bot left out, a Bot not named and a service off see nothing', async () => {
    for (const choice of [
      { ...allTools, bots: { mode: 'all' as const, except: [BOT.sessionId] } },
      { ...allTools, bots: { mode: 'some' as const, ids: ['other-bot'] } },
      { ...allTools, enabled: false },
    ]) {
      const setup = audioDeps()

      setup.choices.set(`${MAKER}:elevenlabs`, choice)
      expect(await names(setup)).toEqual([])
    }
  })

  test('a Bot named among some sees them', async () => {
    const setup = audioDeps()

    setup.choices.set(`${MAKER}:elevenlabs`, {
      ...allTools,
      bots: { mode: 'some', ids: [BOT.sessionId] },
    })
    expect(await names(setup)).toHaveLength(4)
  })

  test('outside a Bot, with the switch off, without storage or without a working key: nothing', async () => {
    expect(await names(audioDeps(), MAKER, 'plain-chat')).toEqual([])
    expect(
      await names(audioDeps({ settings: () => ({ ...audioSettings, audioTools: false }) })),
    ).toEqual([])
    expect(await names(audioDeps({ storageOn: () => false }))).toEqual([])
    const missing = audioDeps()

    missing.keys.clear()
    expect(await names(missing)).toEqual([])
  })

  test("a teammate talking to the Bot sees them too, on the maker's key", async () => {
    expect(await names(audioDeps(), TEAMMATE)).toHaveLength(4)
  })
})

describe('making audio', () => {
  test('speech is made with an account voice and kept in the Bot files', async () => {
    const setup = audioDeps()
    const result = await call(setup, 'voice_speech', { text: 'Olá, pessoal' })

    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toMatchObject({
      file: { folder: 'gerados/audio', name: 'fala-2026-12-18-12h00.mp3' },
      url: 'https://files.example/ticket',
    })
    expect(setup.calls.map((sent) => sent.url)).toEqual([
      'https://api.elevenlabs.io/v2/voices?page_size=100',
      'https://api.elevenlabs.io/v1/text-to-speech/VoiceAbc123?output_format=mp3_44100_128',
    ])
    expect(setup.saved[0]?.bytes.byteLength).toBe(6)
    expect(setup.usage.get(`${BOT.sessionId}:2026-12-18`)).toEqual({
      count: 1,
      byTool: { speech: 1 },
    })
  })

  test('a voice not in the account is refused with the voices it has', async () => {
    const setup = audioDeps()
    const result = await call(setup, 'voice_speech', { text: 'Oi', voice: 'Famous Actor' })

    expect(text(result)).toBe(
      'voice_voice_unavailable: This voice is not in the account. Voices: Ana',
    )
    expect(setup.saved).toHaveLength(0)
    expect(setup.usage.get(`${BOT.sessionId}:2026-12-18`)?.count).toBe(0)
  })

  test('a sound effect sends only the description and length', async () => {
    const setup = audioDeps()

    await call(setup, 'voice_sound_effect', { description: 'rain on a tin roof', seconds: 4 })
    const sent = setup.calls[0]!

    expect(sent.url).toBe(
      'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
    )
    expect(JSON.parse(sent.init?.body as string)).toEqual({
      text: 'rain on a tin roof',
      duration_seconds: 4,
    })
    expect(setup.saved[0]?.name).toBe('efeito-2026-12-18-12h00.mp3')
  })

  test("cleaning a recording reads the Bot's own file, for its maker only", async () => {
    const setup = audioDeps()
    const result = await call(setup, 'voice_clean_audio', { fileId: 'file-1' })

    expect(result.isError).toBeUndefined()
    expect(setup.calls[0]?.url).toBe('https://api.elevenlabs.io/v1/audio-isolation')
    expect(setup.calls[0]?.init?.body).toBeInstanceOf(FormData)
    expect(
      text(await call(setup, 'voice_clean_audio', { fileId: 'file-1' }, TEAMMATE)),
    ).toStartWith('voice_audio_owner_only')
  })

  test('the guide spends nothing', async () => {
    const setup = audioDeps()
    const result = await call(setup, 'voice_audio_guide', {})

    expect(text(result)).toContain('Never create, design or clone a voice')
    expect(setup.calls).toHaveLength(0)
  })

  test('inputs out of bounds are refused before any call', async () => {
    const setup = audioDeps()

    for (const [tool, args] of [
      ['voice_speech', { text: 'x'.repeat(2501) }],
      ['voice_speech', { text: '   ' }],
      ['voice_sound_effect', { description: 'boom', seconds: 31 }],
      ['voice_sound_effect', { description: 'boom', seconds: 0.2 }],
      ['voice_sound_effect', { description: 'x'.repeat(451) }],
      ['voice_clean_audio', { fileId: '' }],
      ['voice_speech', { text: 'ok', model: 'other' }],
    ] as const)
      expect(text(await call(setup, tool, args))).toStartWith('voice_audio_input_invalid')
    expect(setup.calls).toHaveLength(0)
  })
})

describe('when the call cannot go through', () => {
  test('the daily limit of the Bot is kept, and failed calls give their slot back', async () => {
    const setup = audioDeps()

    setup.answer(400)
    expect(text(await call(setup, 'voice_sound_effect', { description: 'boom' }))).toStartWith(
      'voice_provider_unreachable',
    )
    setup.answer(200)
    for (let i = 0; i < 3; i++)
      expect(
        (await call(setup, 'voice_sound_effect', { description: 'boom' })).isError,
      ).toBeUndefined()
    const over = await call(setup, 'voice_sound_effect', { description: 'boom' })

    expect(text(over)).toStartWith('voice_audio_daily_limit')
    expect(setup.calls).toHaveLength(4)
  })

  test('a missing key, a refused key and an account without credit each say so', async () => {
    const refused = audioDeps()

    refused.answer(401)
    expect(text(await call(refused, 'voice_sound_effect', { description: 'boom' }))).toStartWith(
      'voice_key_invalid',
    )
    expect(refused.keys.get(`${MAKER}:elevenlabs`)?.status).toBe('invalid')

    const broke = audioDeps()

    broke.answer(402)
    expect(text(await call(broke, 'voice_sound_effect', { description: 'boom' }))).toStartWith(
      'voice_provider_no_credit',
    )

    const missing = audioDeps()
    const module = await audioToolModuleWith(turnOf(MAKER), missing.deps)

    missing.keys.clear()
    const result = await module.handlers(turnOf(MAKER)).voice_sound_effect!({
      description: 'boom',
    })

    expect(text(result)).toStartWith('voice_key_missing')
  })

  test('nothing of the key comes back in any answer', async () => {
    for (const status of [401, 402, 429, 500]) {
      const setup = audioDeps()

      setup.answer(status)
      const result = await call(setup, 'voice_speech', { text: 'Oi', voice: 'VoiceAbc123' })

      expect(JSON.stringify(result)).not.toContain('el-fixture')
    }
  })

  test('a recording of the wrong type or too large is refused', async () => {
    const { botRecordingCheck } = await import('./recording')

    expect(() => botRecordingCheck({ size: 10, contentType: 'video/mp4' })).toThrow(
      'Only an audio recording can be cleaned',
    )
    expect(() => botRecordingCheck({ size: 26 * 1024 * 1024, contentType: 'audio/mpeg' })).toThrow(
      'The recording is over 25 MB',
    )
    expect(botRecordingCheck({ size: 10, contentType: 'audio/mpeg; charset=x' })).toBe('audio/mpeg')
  })
})
