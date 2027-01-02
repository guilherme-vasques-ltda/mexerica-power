// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Who may say yes out loud to what is sent, deleted or paid, on every way a voice gets here.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import { QUICK_LOCALES } from '../../../../src/mexerica/skyberga/copy.quick.ts'
import { createLiveQuestion } from '../../skyberga/live/live-question.ts'
import { answerOf } from './answer-words.ts'
import { createHold } from './hold.ts'
import { createPanelVoice } from './panel-voice.ts'

import type { HoldFor } from './hold.ts'
import type { PanelVoiceOptions } from './panel-voice-types.ts'
import type { AsrEngine, AsrEvent } from './voice/asr.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

const KINDS = ['send', 'delete', 'pay'] as const
const grant: SkybergaGrant = {
  userId: 'u',
  deviceId: 'd',
  conversationId: 'chat',
  sessionId: 's1',
  generation: 1,
  mode: 'act',
}

function rig(kind: HoldFor['kind'], byName = false) {
  const listeners = new Set<(event: AsrEvent) => void>()
  const say = (event: AsrEvent) => {
    for (const listener of [...listeners]) listener(event)
  }
  let last = ''
  const asr: AsrEngine = {
    id: 'fake',
    onEvent(listener) {
      listeners.add(listener)

      return () => void listeners.delete(listener)
    },
    async start() {
      say({ type: 'ready' })

      return true
    },
    async stop() {
      if (last) say({ type: 'final', text: last })
    },
    cancel() {},
  }
  const hold = createHold(
    { subscribe: () => () => {} },
    { checkpoint: async () => ({ grant, lookAgain: false }) },
  )
  const sent: string[] = []
  const heard = { unconfirmed: 0 }
  const options: PanelVoiceOptions = {
    asr,
    hold,
    settings: () => ({
      quick: {
        enabled: true,
        voiceLocal: true,
        voiceContinuous: byName,
        wakeWord: 'skyberga',
        words: [],
        quietMusic: false,
      },
      listenWhilePointing: false,
    }),
    session: () => ({ id: 's1', pointing: false }),
    liveOn: () => false,
    microphone: { granted: () => true, ask: async () => true },
    control: () => true,
    instant: () => ({ handled: false }),
    send(text) {
      sent.push(text)
    },
    show: () => {},
    used: () => {},
    work: {
      activity: () => ({ step: null, needs: null, hold: false, missed: false, job: null }),
      paused: () => false,
      onActivity: () => () => {},
    },
    locale: () => 'pt-BR',
  }
  const voice = createPanelVoice(options)

  hold.subscribe(() => {})
  hold.onUnconfirmed(() => {
    heard.unconfirmed++
  })

  /** A question, and how it ended. `open` while nobody answered it. */
  async function ask(seen = true) {
    const ended = { how: 'open' as unknown }

    const over = (how: unknown) => {
      ended.how = how !== null && typeof how === 'object' ? 'yes' : how
    }

    hold
      .wait(grant, { kind, what: 'other', to: 'Bia' }, new AbortController().signal)
      .then(over, over)
    await sleep(1)
    if (seen) see()

    return ended
  }
  function see() {
    const now = hold.current()!

    hold.shown(now.id, now.check)
  }

  return {
    voice,
    hold,
    sent,
    heard,
    ask,
    see,
    async hears(text: string) {
      say({ type: 'partial', text })
      say({ type: 'final', text })
      await sleep(1)
    },
    async press() {
      voice.request('startVoice')
      await sleep(1)
    },
    async release(text: string) {
      last = text
      voice.request('stopVoice')
      await sleep(1)
      last = ''
    },
    end() {
      const now = hold.current()

      if (now) hold.cancel(now.id)
      voice.dispose()
    },
  }
}

test('with the microphone open for the name, a yes leaves the question open and a no ends it', async () => {
  for (const kind of KINDS) {
    const r = rig(kind, true)

    r.voice.refresh()
    await sleep(1)
    const asked = await r.ask()

    for (const text of ['sim', 'ok', 'Skyberga, sim', 'Skyberga, pode']) await r.hears(text)
    assert.deepEqual([asked.how, r.sent, r.heard.unconfirmed], ['open', [], 4], kind)
    await r.hears('não')
    assert.equal(asked.how, 'cancelled', kind)
    const again = await r.ask()

    await r.hears('Skyberga, não')
    assert.deepEqual([again.how, r.sent], ['cancelled', []], kind)
    r.end()
  }
})

test('with no need for the name after an answer, a yes still leaves the question open', async () => {
  for (const kind of KINDS) {
    const r = rig(kind, true)

    r.voice.refresh()
    await sleep(1)
    r.voice.answered()
    const asked = await r.ask()

    await r.hears('sim')
    assert.deepEqual([asked.how, r.sent], ['open', []], kind)
    r.end()
  }
})

test('the button pressed with the question in view, and let go, confirms or refuses it', async () => {
  for (const kind of KINDS) {
    const r = rig(kind)
    const yes = await r.ask()

    await r.press()
    await r.release('sim')
    assert.deepEqual([yes.how, r.sent, r.heard.unconfirmed], ['yes', [], 0], kind)
    const no = await r.ask()

    await r.press()
    await r.release('não')
    assert.deepEqual([no.how, r.sent], ['cancelled', []], kind)
    r.end()
  }
})

test('a yes is only for the question in view at the press, and only once the button is let go', async () => {
  for (const kind of KINDS) {
    const before = rig(kind)

    await before.press()
    const late = await before.ask()

    await before.release('pode')
    assert.deepEqual([late.how, before.sent], ['open', []], `${kind}: pressed before it came`)
    before.end()

    const hidden = rig(kind)
    const unseen = await hidden.ask(false)

    await hidden.press()
    hidden.see()
    await hidden.release('sim')
    assert.equal(unseen.how, 'open', `${kind}: pressed before it was in view`)
    hidden.end()

    const held = rig(kind)
    const asked = await held.ask()

    await held.press()
    await held.hears('sim')
    assert.equal(asked.how, 'open', `${kind}: still pressed`)
    held.end()

    const moved = rig(kind)

    await moved.ask()
    await moved.press()
    moved.hold.cancel(moved.hold.current()!.id)
    const other = await moved.ask()

    await moved.release('sim')
    assert.deepEqual([other.how, moved.sent], ['open', []], `${kind}: another question`)
    moved.end()
  }
})

test('in Live a yes leaves the question open, however many times, and a no ends it', async () => {
  for (const kind of KINDS) {
    const r = rig(kind)
    const live = createLiveQuestion(
      r.hold,
      () => null,
      () => null,
      2,
    )
    const asked = await r.ask()

    live.hear('user', 'sim')
    await sleep(10)
    live.hear('user', 'sim sim')
    await sleep(10)
    assert.deepEqual([asked.how, r.heard.unconfirmed], ['open', 2], kind)
    live.hear('user', 'sim sim não')
    await sleep(10)
    assert.equal(asked.how, 'cancelled', kind)
    live.dispose()
    r.end()
  }
})

test('the word the bar asks to be written is a yes in each language', () => {
  for (const [locale, copy] of Object.entries(QUICK_LOCALES)) {
    const line = copy['To confirm, click the button or write “yes”.']
    const word = /[“«„「]([^”»“」]+)/u.exec(line)?.[1] ?? ''

    for (const kind of KINDS) assert.equal(answerOf(word, kind), 'yes', `${locale}: ${word}`)
  }
})
