import { describe, expect, test } from 'bun:test'

import { AUDIO_CHOICE_OFF, audioChoiceOf, botAllowed, withBot } from './choice'

const on = { enabled: true, tools: ['speech' as const], skill: true }

describe('which Bots may use a service', () => {
  test('all lets every Bot in but those left out', () => {
    const choice = { ...on, bots: { mode: 'all' as const, except: ['b2'] } }

    expect(botAllowed(choice, 'b1')).toBe(true)
    expect(botAllowed(choice, 'b2')).toBe(false)
  })

  test('some lets in only the Bots named, and none names no Bot', () => {
    expect(botAllowed({ ...on, bots: { mode: 'some', ids: ['b1'] } }, 'b1')).toBe(true)
    expect(botAllowed({ ...on, bots: { mode: 'some', ids: ['b1'] } }, 'b2')).toBe(false)
    expect(botAllowed({ ...on, bots: { mode: 'some', ids: [] } }, 'b1')).toBe(false)
  })

  test('a service off, or with no tool chosen, lets no Bot in', () => {
    expect(botAllowed({ ...on, enabled: false, bots: { mode: 'all', except: [] } }, 'b1')).toBe(
      false,
    )
    expect(botAllowed({ ...on, tools: [], bots: { mode: 'all', except: [] } }, 'b1')).toBe(false)
    expect(botAllowed(AUDIO_CHOICE_OFF, 'b1')).toBe(false)
  })

  test('one Bot is let in or left out from its own screen, the rest as they were', () => {
    const all = { ...on, bots: { mode: 'all' as const, except: [] } }
    const some = { ...on, bots: { mode: 'some' as const, ids: ['b1'] } }

    expect(withBot(all, 'b2', false).bots).toEqual({ mode: 'all', except: ['b2'] })
    expect(withBot(withBot(all, 'b2', false), 'b2', true).bots).toEqual({
      mode: 'all',
      except: [],
    })
    expect(withBot(some, 'b2', true).bots).toEqual({ mode: 'some', ids: ['b1', 'b2'] })
    expect(withBot(some, 'b1', false).bots).toEqual({ mode: 'some', ids: [] })
  })

  test('a saved choice this build cannot read is off, and repeats are dropped', () => {
    expect(audioChoiceOf({ enabled: true, tools: ['clone_voice'] })).toEqual(AUDIO_CHOICE_OFF)
    expect(audioChoiceOf(null)).toEqual(AUDIO_CHOICE_OFF)
    expect(
      audioChoiceOf({
        enabled: true,
        tools: ['clean_audio', 'speech', 'speech'],
        skill: false,
        bots: { mode: 'some', ids: ['b1', 'b1'] },
      }),
    ).toEqual({
      enabled: true,
      tools: ['speech', 'clean_audio'],
      skill: false,
      bots: { mode: 'some', ids: ['b1'] },
    })
  })
})
