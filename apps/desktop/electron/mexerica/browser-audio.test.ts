import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import {
  followBrowserPopupAudio,
  prepareBrowserGuestAudio,
  setBrowserPopupAudio,
} from './browser-audio.ts'

class Contents extends EventEmitter {
  readonly session: object
  readonly hostWebContents: object | null
  readonly type: string
  muted = false
  writes: boolean[] = []
  destroyed = false

  constructor(session: object, host: object | null, type = 'webview') {
    super()
    this.session = session
    this.hostWebContents = host
    this.type = type
  }

  getType = () => this.type
  isDestroyed = () => this.destroyed
  isAudioMuted = () => this.muted
  setAudioMuted = (muted: boolean) => {
    this.muted = muted
    this.writes.push(muted)
  }
}

test('mutes only the matching browser guest before navigation, even in a shared session', () => {
  const app = new EventEmitter()
  const session = {}
  const owner = {}
  const personal = new Contents(session, owner)
  const foreign = new Contents(session, {})
  const wrongSession = new Contents({}, owner)
  const bot = new Contents(session, owner)

  prepareBrowserGuestAudio(app, owner, session, {}, 'sandbox=yes')
  app.emit('web-contents-created', {}, personal)
  prepareBrowserGuestAudio(app, owner, session, {}, 'sandbox=yes,mexericaAgentTab=bot-1')
  for (const view of [foreign, wrongSession, bot]) app.emit('web-contents-created', {}, view)

  assert.deepEqual(personal.writes, [])
  assert.deepEqual(foreign.writes, [])
  assert.deepEqual(wrongSession.writes, [])
  assert.deepEqual(bot.writes, [true])
  assert.equal(app.listenerCount('web-contents-created'), 0)
})

test('never consumes a vetoed or aborted attach when another guest is created', async () => {
  const app = new EventEmitter()
  const session = {}
  const owner = {}
  const event = { defaultPrevented: false }
  const next = new Contents(session, owner)

  prepareBrowserGuestAudio(app, owner, session, event, 'mexericaAgentTab=bot-1')
  event.defaultPrevented = true
  app.emit('web-contents-created', {}, next)
  assert.deepEqual(next.writes, [])

  prepareBrowserGuestAudio(app, owner, session, {}, 'mexericaAgentTab=bot-2')
  await Promise.resolve()
  app.emit('web-contents-created', {}, next)
  assert.deepEqual(next.writes, [])
  assert.equal(app.listenerCount('web-contents-created'), 0)
})

test('uses a saved override before navigation on a replacement guest', () => {
  const app = new EventEmitter()
  const session = {}
  const owner = {}
  const bot = new Contents(session, owner)
  const personal = new Contents(session, owner)

  prepareBrowserGuestAudio(app, owner, session, {}, 'mexericaAgentTab=bot,mexericaTabMuted=no')
  app.emit('web-contents-created', {}, bot)
  prepareBrowserGuestAudio(app, owner, session, {}, 'mexericaTabMuted=yes')
  app.emit('web-contents-created', {}, personal)

  assert.deepEqual(bot.writes, [false])
  assert.deepEqual(personal.writes, [true])
})

test('bot popups inherit the audio choice recursively without crossing tabs or owners', () => {
  const app = new EventEmitter()
  const session = {}
  const owner = {}
  const root = new Contents(session, owner)
  const personal = new Contents(session, owner)
  const child = new Contents(session, null, 'window')
  const nested = new Contents(session, null, 'window')
  const unrelated = new Contents(session, null, 'window')
  const laterChild = new Contents(session, null, 'window')

  prepareBrowserGuestAudio(app, owner, session, {}, 'mexericaAgentTab=bot')
  app.emit('web-contents-created', {}, root)
  followBrowserPopupAudio(root, child)
  followBrowserPopupAudio(child, nested)
  followBrowserPopupAudio(personal, unrelated)

  assert.deepEqual(child.writes, [true])
  assert.deepEqual(nested.writes, [true])
  assert.deepEqual(unrelated.writes, [])
  assert.equal(setBrowserPopupAudio({}, root, false), false)
  assert.equal(setBrowserPopupAudio(owner, personal, false), false)
  assert.equal(setBrowserPopupAudio(owner, root, 'no'), false)
  assert.equal(setBrowserPopupAudio(owner, root, false), true)
  assert.equal(root.muted, false)
  assert.equal(child.muted, false)
  assert.equal(nested.muted, false)

  child.destroyed = true
  child.emit('destroyed')
  followBrowserPopupAudio(nested, laterChild)
  assert.equal(laterChild.muted, false)
  assert.equal(setBrowserPopupAudio(owner, root, true), true)
  assert.deepEqual(child.writes, [true, false])
  assert.equal(laterChild.muted, true)
})
