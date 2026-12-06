import { describe, expect, test } from 'bun:test'

import { afterGoodbye, SilenceClock, SILENCE_WARN_SECONDS, warning } from './ending'

function clockOf(seconds = 60) {
  let now = 0
  const said: string[] = []
  const state = { busy: false }
  const silence = new SilenceClock({
    seconds,
    now: () => now,
    busy: () => state.busy,
    warn: (inSeconds) => said.push(`warn ${inSeconds}`),
    cancel: () => said.push('cancel'),
    end: () => said.push('end'),
  })
  let seq = 0
  const wait = (ms: number) => {
    for (let step = 0; step < ms; step += 1_000) {
      now += 1_000
      silence.tick()
    }
  }
  const skip = (ms: number) => {
    now += ms
  }
  const person = (text = 'oi') => {
    silence.upstream({ type: 'transcript', speaker: 'person', text }, seq)
  }
  const operatorSays = () => {
    silence.upstream({ type: 'audio', pcm: new Uint8Array(2) }, ++seq)
  }
  const mic = (sample: number) => {
    const pcm = new Uint8Array(4)

    new DataView(pcm.buffer).setInt16(0, sample, true)
    silence.sent(pcm.byteLength, pcm)
  }

  return {
    silence,
    said,
    state,
    wait,
    person,
    operatorSays,
    mic,
    skip,
    played: () => silence.played(seq),
  }
}

describe('the silence clock', () => {
  test('warns before the end, then ends the call once the warning ran out', () => {
    const c = clockOf(60)

    c.wait(49_000)
    expect(c.said).toEqual([])
    c.wait(1_000)
    expect(c.said).toEqual([`warn ${SILENCE_WARN_SECONDS}`])
    c.wait(9_000)
    expect(c.said).toHaveLength(1)
    c.wait(1_000)
    expect(c.said).toEqual([`warn ${SILENCE_WARN_SECONDS}`, 'end'])
  })

  test('the person speaking during the warning cancels it and starts the clock again', () => {
    const c = clockOf(60)

    c.wait(50_000)
    c.person('ainda estou aqui')
    expect(c.said).toEqual([`warn ${SILENCE_WARN_SECONDS}`, 'cancel'])
    c.wait(49_000)
    expect(c.said).toHaveLength(2)
    c.wait(1_000)
    expect(c.said.at(-1)).toBe(`warn ${SILENCE_WARN_SECONDS}`)
  })

  test('while the Bot works on a request of this call, the clock never runs', () => {
    const c = clockOf(60)

    c.state.busy = true
    c.wait(120_000)
    expect(c.said).toEqual([])
    c.state.busy = false
    c.wait(49_000)
    expect(c.said).toEqual([])
    c.wait(1_000)
    expect(c.said).toEqual([`warn ${SILENCE_WARN_SECONDS}`])
  })

  test('the operator talking holds the clock until the app played its audio', () => {
    const c = clockOf(60)

    c.wait(40_000)
    c.operatorSays()
    c.wait(20_000)
    expect(c.said).toEqual([])
    c.played()
    c.wait(49_000)
    expect(c.said).toEqual([])
    c.wait(2_000)
    expect(c.said).toEqual([`warn ${SILENCE_WARN_SECONDS}`])
  })

  test('a muted or noisy microphone is silence: empty words and noise never reset it', () => {
    const c = clockOf(60)

    c.wait(30_000)
    c.person('   ')
    c.mic(200)
    c.wait(20_000)
    expect(c.said).toEqual([`warn ${SILENCE_WARN_SECONDS}`])
  })

  test('a loud microphone only holds the warning back; it never resets the clock', () => {
    const c = clockOf(60)

    c.wait(49_000)
    c.skip(500)
    c.mic(5_000)
    c.skip(500)
    c.silence.tick()
    expect(c.said).toEqual([])
    c.wait(1_000)
    expect(c.said).toEqual([`warn ${SILENCE_WARN_SECONDS}`])
  })
})

describe('the warnings', () => {
  test('the connection warning cites the provider limit of about 10 minutes', () => {
    expect(String(warning('connection', 30))).toContain('about 10 minutes')
    expect(String(warning('silence', 10))).toContain('10 seconds')
  })

  test('a reason with no warning says nothing', () => {
    expect(warning('hangup', 5)).toBeUndefined()
  })
})

describe('after a goodbye', () => {
  function goodbye(talking: () => boolean) {
    let now = 0
    let timers: { at: number; run: () => void }[] = []
    let ended = -1

    afterGoodbye(
      {
        now: () => now,
        after: (ms, run) => {
          timers.push({ at: now + ms, run })

          return () => undefined
        },
      },
      { talking },
      () => {
        ended = now
      },
    )
    for (;;) {
      const [next, ...rest] = timers.toSorted((a, b) => a.at - b.at)

      if (ended >= 0 || !next) break
      timers = rest
      now = next.at
      next.run()
    }

    return ended
  }

  test('ends once the goodbye sentence had time to start and stopped', () => {
    expect(goodbye(() => false)).toBe(1_600)
  })

  test('waits while the sentence plays, never longer than the longest wait', () => {
    expect(goodbye(() => true)).toBe(5_000)
  })
})
