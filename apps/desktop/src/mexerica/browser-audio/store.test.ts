import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import {
  bindBrowserAudio,
  browserAudioPreferences,
  clearBrowserAudio,
  getBrowserAudio,
  markBrowserAudioAgent,
  toggleBrowserAudio,
} from './store.ts'

class Guest extends EventEmitter {
  muted = false
  audible = false
  writes: boolean[] = []
  setAudioMuted = (muted: boolean) => {
    this.muted = muted
    this.writes.push(muted)
  }

  isCurrentlyAudible = () => this.audible
  addEventListener = (event: string, handler: () => void) => this.on(event, handler)
  removeEventListener = (event: string, handler: () => void) => this.off(event, handler)
}

test('bot and personal tabs start independently and toggling records an explicit choice', () => {
  markBrowserAudioAgent('bot', 'token')
  assert.deepEqual(getBrowserAudio('bot'), {
    audible: false,
    muted: true,
    userOverride: false,
    agentToken: 'token',
  })
  assert.equal(getBrowserAudio('personal').muted, false)

  toggleBrowserAudio('bot')
  assert.equal(getBrowserAudio('bot').muted, false)
  assert.equal(getBrowserAudio('bot').userOverride, true)
  assert.equal(getBrowserAudio('personal').muted, false)
  assert.equal(
    browserAudioPreferences('bot', 'sandbox=yes'),
    'sandbox=yes,mexericaAgentTab=token,mexericaTabMuted=no',
  )
  toggleBrowserAudio('personal')
  assert.equal(
    browserAudioPreferences('personal', 'sandbox=yes'),
    'sandbox=yes,mexericaTabMuted=yes',
  )
  clearBrowserAudio('bot')
  clearBrowserAudio('personal')
})

test('reload and guest replacement apply the choice until the tab closes', () => {
  markBrowserAudioAgent('reload', 'agent-2')
  const first = new Guest()
  const previews: boolean[] = []
  const unbind = bindBrowserAudio('reload', first, {
    applyToPopups: (muted) => previews.push(muted),
  })

  first.emit('dom-ready')
  assert.equal(first.muted, true)
  toggleBrowserAudio('reload')
  first.emit('dom-ready')
  assert.deepEqual(first.writes, [true, false, false])
  assert.deepEqual(previews, [true, false, false])

  unbind()
  const replacement = new Guest()
  const dispose = bindBrowserAudio('reload', replacement)

  replacement.emit('dom-ready')
  assert.deepEqual(replacement.writes, [false])
  clearBrowserAudio('reload')
  dispose()
  assert.equal(getBrowserAudio('reload').userOverride, false)
  assert.equal(browserAudioPreferences('reload', 'sandbox=yes'), 'sandbox=yes')
  assert.deepEqual(first.writes, [true, false, false])
})

test('the media indicator reflects actual audio and clears when a guest detaches', () => {
  const guest = new Guest()
  const dispose = bindBrowserAudio('media', guest)

  guest.emit('dom-ready')
  guest.audible = true
  guest.emit('media-started-playing')
  assert.equal(getBrowserAudio('media').audible, true)
  guest.emit('media-paused')
  assert.equal(getBrowserAudio('media').audible, true)
  guest.audible = false
  guest.emit('media-paused')
  assert.equal(getBrowserAudio('media').audible, false)
  guest.audible = true
  guest.emit('media-started-playing')
  dispose()
  assert.equal(getBrowserAudio('media').audible, false)
  assert.equal(guest.listenerCount('dom-ready'), 0)
  assert.equal(guest.listenerCount('media-started-playing'), 0)
})

test('native audibility changes update the tab even without an HTML media event', () => {
  const guest = new Guest()
  const events = new EventEmitter()
  const unbind = bindBrowserAudio('native-audio', guest, {
    observeAudible: (update) => {
      events.on('audible', update)

      return () => events.off('audible', update)
    },
  })

  guest.emit('dom-ready')
  events.emit('audible', true)
  assert.equal(getBrowserAudio('native-audio').audible, true)
  unbind()
  events.emit('audible', true)
  assert.equal(getBrowserAudio('native-audio').audible, false)
  assert.equal(events.listenerCount('audible'), 0)
})
