import { describe, expect, test } from 'bun:test'

import { audioToolModuleWith } from './module'
import { MAKER, TEAMMATE, audioDeps, turnOf } from './test-doubles'

import type { ToolResult } from '@/lib/mcp/protocol'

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
const used = (setup: ReturnType<typeof audioDeps>) =>
  [...setup.usage.values()].reduce((sum, row) => sum + row.count, 0)
const effect = { description: 'boom' }
const generated = (setup: ReturnType<typeof audioDeps>) =>
  setup.calls.filter((sent) => sent.url.includes('/sound-generation')).length
const saveFails = () => audioDeps({ save: () => Promise.reject(new Error('quota el-fixture')) })

describe("a Bot's day of audio", () => {
  test('audio made but not saved counts toward the day, and says so without the key', async () => {
    const setup = saveFails()
    const result = await call(setup, 'voice_sound_effect', effect)

    expect(text(result)).toStartWith('voice_audio_not_saved')
    expect(JSON.stringify(result)).not.toContain('el-fixture')
    expect(used(setup)).toBe(1)
    expect(generated(setup)).toBe(1)
  })

  test('a call refused before any audio is made gives its slot back', async () => {
    const missing = audioDeps()
    const module = await audioToolModuleWith(turnOf(MAKER), missing.deps)

    missing.keys.clear()
    expect(text(await module.handlers(turnOf(MAKER)).voice_sound_effect!(effect))).toStartWith(
      'voice_key_missing',
    )
    expect(used(missing)).toBe(0)

    const invalid = audioDeps()

    expect(text(await call(invalid, 'voice_sound_effect', { description: '' }))).toStartWith(
      'voice_audio_input_invalid',
    )
    expect(used(invalid)).toBe(0)

    const noFile = audioDeps({
      recording: () =>
        Promise.reject(
          Object.assign(new Error('No such recording'), {
            code: 'voice_audio_file_missing',
          }),
        ),
    })

    expect(text(await call(noFile, 'voice_clean_audio', { fileId: 'f1' }))).toStartWith(
      'voice_audio_file_missing',
    )
    expect(used(noFile)).toBe(0)

    for (const status of [400, 401, 402, 403, 404, 429]) {
      const setup = audioDeps()

      setup.answer(status)
      expect((await call(setup, 'voice_sound_effect', effect)).isError).toBe(true)
      expect(used(setup)).toBe(0)
    }
  })

  test('a provider 5xx counts, since it does not prove no audio was made', async () => {
    for (const status of [500, 502, 503, 504]) {
      const setup = audioDeps()

      setup.answer(status)
      expect(text(await call(setup, 'voice_sound_effect', effect))).toStartWith(
        'voice_provider_unreachable',
      )
      expect(used(setup)).toBe(1)
    }
  })

  test('a call whose answer never came counts, since the audio may have been made', async () => {
    const setup = audioDeps({ upstream: () => Promise.reject(new Error('timed out')) })

    expect(text(await call(setup, 'voice_sound_effect', effect))).toStartWith(
      'voice_provider_unreachable',
    )
    expect(used(setup)).toBe(1)
  })

  test("a teammate's turn at the limit is refused without calling the provider", async () => {
    const setup = audioDeps()

    for (let i = 0; i < 3; i++) await call(setup, 'voice_sound_effect', effect)
    const over = await call(setup, 'voice_sound_effect', effect, TEAMMATE)

    expect(text(over)).toStartWith('voice_audio_daily_limit')
    expect(generated(setup)).toBe(3)
  })

  test('with every save failing, calls still stop at the daily limit', async () => {
    const setup = saveFails()
    const answers: string[] = []

    for (let i = 0; i < 6; i++) answers.push(text(await call(setup, 'voice_sound_effect', effect)))
    expect(answers.filter((answer) => answer.startsWith('voice_audio_not_saved'))).toHaveLength(3)
    expect(answers.slice(3).every((answer) => answer.startsWith('voice_audio_daily_limit'))).toBe(
      true,
    )
    expect(generated(setup)).toBe(3)
  })
})
