// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { before, beforeEach, mock, test } from 'node:test'

class FakeNotification extends EventEmitter {
  static readonly shown: FakeNotification[] = []
  static readonly isSupported = () => true
  readonly options: { title: string; body: string }
  constructor(options: { title: string; body: string }) {
    super()
    this.options = options
  }
  show() {
    FakeNotification.shown.push(this)
  }
}
const sent: { channel: string; payload: unknown }[] = []
const win = (focused: boolean) => {
  const state = { destroyed: false }
  const navigation = new EventEmitter()

  return {
    isFocused: () => focused,
    isDestroyed: () => state.destroyed,
    destroy: () => {
      state.destroyed = true
    },
    isMinimized: () => false,
    restore: () => {},
    isVisible: () => true,
    show: () => {},
    focus: () => {},
    webContents: {
      once: (event: string, listener: () => void) => void navigation.once(event, listener),
      navigate: () => void navigation.emit('did-navigate'),
      isDestroyed: () => state.destroyed,
      send: (channel: string, payload: unknown) => void sent.push({ channel, payload }),
    },
  }
}
const windows: ReturnType<typeof win>[] = []
let account = 'jeun'
let switching = true
const opened: string[] = []
const switchedTo: string[] = []
let notifyComputerShared: typeof import('./notify.ts').notifyComputerShared
let notifyAgentStopped: typeof import('./notify.ts').notifyAgentStopped
let notifyMention: typeof import('./notify.ts').notifyMention
let setVisibleSessions: typeof import('./notify.ts').setVisibleSessions
let setSilencedUntil: typeof import('../mexerica/notice-gate.ts').setSilencedUntil

before(async () => {
  mock.module('electron', {
    namedExports: {
      BrowserWindow: {
        getAllWindows: () => windows,
        getFocusedWindow: () => windows.find((w) => w.isFocused()) ?? null,
      },
      Notification: FakeNotification,
    },
  })
  mock.module('../auth-session.ts', { namedExports: { authSession: { context: () => account } } })
  mock.module('../main/account-leave-core.ts', { namedExports: { accountOf: (a: string) => a } })
  mock.module('../main/account-for-link.ts', {
    namedExports: {
      openAsAccount: async (owner: string, open: () => Promise<void>) => {
        switchedTo.push(owner)
        if (switching) account = owner
        await open()
      },
    },
  })
  mock.module('../main/deep-links.ts', {
    namedExports: {
      openAppPath: async (path: string) => void opened.push(path),
    },
  })
  ;({ notifyComputerShared, notifyAgentStopped, notifyMention, setVisibleSessions } =
    await import('./notify.ts'))
  ;({ setSilencedUntil } = await import('../mexerica/notice-gate.ts'))
})
beforeEach(() => {
  setSilencedUntil(null)
  FakeNotification.shown.length = 0
  opened.length = 0
  switchedTo.length = 0
  account = 'jeun'
  switching = true
  windows.length = 0
  sent.length = 0
})

const share = (
  key: string,
  parentWindow: ReturnType<typeof win>,
  title = 'Mac is now shared with you',
  body = 'Your Bots and tasks can run on it now.',
) =>
  notifyComputerShared({
    key,
    title,
    body,
    teamId: 'team-a',
    parentWindow: parentWindow as never,
  })

test('only a focused asking window shows the toast; behind another window it notifies', () => {
  const typingHere = win(true)
  const behind = win(false)

  windows.push(typingHere, behind)
  assert.equal(share('jeun:team-a:mac:use', typingHere), 'in-app')
  assert.equal(share('jeun:team-a:box:use', behind), 'notification')
  assert.equal(FakeNotification.shown.length, 1)
  assert.equal(share('jeun:team-a:box:use', typingHere), 'duplicate')
  // Another account in the same team still hears of it.
  assert.equal(share('maya:team-a:box:use', typingHere), 'in-app')
})

test('a click opens the notice’s team, as the account it was raised for', async () => {
  share('jeun:team-a:pc:use', win(false))
  account = 'other'
  FakeNotification.shown[0].emit('click')
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(switchedTo, ['jeun'])
  assert.deepEqual(opened, ['/teams/team-a/agents'])
})

test('a notice the renderer could not have written is cut short or refused', () => {
  share('jeun:team-a:long:use', win(false), 'T'.repeat(5000), 'B'.repeat(5000))
  const { title, body } = FakeNotification.shown[0].options

  assert.equal(title.length, 200)
  assert.equal(body.length, 400)
  assert.ok(title.endsWith('…'))
  assert.throws(() => share('k'.repeat(257), win(false)), RangeError)
  assert.equal(FakeNotification.shown.length, 1)
})

test('only the latest 500 notices are remembered', () => {
  const here = win(true)

  assert.equal(share('jeun:team-b:first:use', here), 'in-app')
  for (let i = 0; i < 500; i++) share(`jeun:team-b:pc-${String(i)}:use`, here)
  assert.equal(share('jeun:team-b:pc-499:use', here), 'duplicate')
  // The oldest one was let go, so it would be announced again.
  assert.equal(share('jeun:team-b:first:use', here), 'in-app')
})

const stopped = (parent: ReturnType<typeof win>, target?: unknown, ...asAccount: unknown[]) =>
  notifyAgentStopped({
    title: 'Done',
    body: 'All set',
    sessionId: 'sess-1',
    teamId: 'team-a',
    target,
    owner: asAccount.length ? asAccount[0] : 'jeun',
    parentWindow: parent as never,
  })
const click = async () => {
  FakeNotification.shown.at(-1)?.emit('click')
  await new Promise((resolve) => setImmediate(resolve))
}

const focused = () => sent.filter((item) => item.channel === 'agent:focus-session')
const seqOf = (payload: unknown) => (payload as { clickSeq: number }).clickSeq

test('a click sends the whole target, its order and its account to the window that raised it', async () => {
  const target = { kind: 'approval', toolCallId: 'call_1', messageId: 'm1' }
  const parent = win(false)

  windows.push(parent)
  stopped(parent, target)
  await click()
  assert.deepEqual(focused(), [
    {
      channel: 'agent:focus-session',
      payload: {
        sessionId: 'sess-1',
        teamId: 'team-a',
        target,
        clickSeq: seqOf(focused()[0].payload),
        owner: 'jeun',
      },
    },
  ])
  assert.ok(Number.isInteger(seqOf(focused()[0].payload)) && seqOf(focused()[0].payload) > 0)
  await click()
  assert.ok(seqOf(focused()[1].payload) > seqOf(focused()[0].payload))
})

test('a mention carries its message as the target', async () => {
  const parent = win(false)

  windows.push(parent)
  notifyMention({
    messageId: 'post-1',
    title: 'Ana mentioned you',
    body: 'hi',
    sessionId: 'chan-1',
    teamId: 'team-a',
    owner: 'jeun',
    parentWindow: parent as never,
  })
  await click()
  assert.deepEqual((focused()[0].payload as { target: unknown }).target, {
    kind: 'mention',
    messageId: 'post-1',
  })
})

test('a target the app could not have written refuses the click; no target is a plain open', async () => {
  const parent = win(false)

  windows.push(parent)
  for (const bad of [
    { kind: 'approval', toolCallId: 'x'.repeat(201) },
    { kind: 'nope', messageId: 'a' },
    { kind: 'reply', messageId: 'a b' },
    'reply',
    null,
  ]) {
    stopped(parent, bad)
    await click()
    assert.deepEqual(sent, [])
  }
  stopped(parent)
  await click()
  assert.equal(focused().length, 1)
  assert.equal((focused()[0].payload as { target?: unknown }).target, undefined)
})

test('after an account switch the click does nothing: no account is switched back to, nothing is opened or sent', async () => {
  const parent = win(false)

  windows.push(parent)
  stopped(parent, { kind: 'question', toolCallId: 'call_2' })
  account = 'other'
  await click()
  assert.deepEqual(switchedTo, [])
  assert.deepEqual(opened, [])
  assert.deepEqual(sent, [])
})

test('a notification raised with no account of its own, or one that is not the one in use, has no provenance and its click does nothing', async () => {
  const parent = win(false)

  windows.push(parent)
  for (const owner of [undefined, null, '', 7, 'other']) {
    stopped(parent, { kind: 'reply', messageId: 'm1' }, owner)
    await click()
  }
  account = ''
  stopped(parent, { kind: 'reply', messageId: 'm1' }, 'jeun')
  await click()
  assert.deepEqual(sent, [])
  assert.deepEqual(switchedTo, [])
  assert.deepEqual(opened, [])
})

test('a click goes only to the window that raised the notification, and only while it lives', async () => {
  const parent = win(false)
  const other = win(false)

  windows.push(parent, other)
  stopped(parent, { kind: 'reply', messageId: 'm1' })
  await click()
  assert.equal(focused().length, 1)
  parent.destroy()
  await click()
  assert.equal(focused().length, 1)
  notifyAgentStopped({ title: 'a', body: 'b', sessionId: 's', teamId: 'team-a', owner: 'jeun' })
  await click()
  assert.equal(focused().length, 1)
  assert.deepEqual(switchedTo, [])
  assert.deepEqual(opened, [])
})

test('a click with no team to name still names the account it was raised for', async () => {
  const parent = win(false)

  windows.push(parent)
  notifyAgentStopped({
    title: 'a',
    body: 'b',
    sessionId: 's',
    owner: 'jeun',
    parentWindow: parent as never,
  })
  await click()
  assert.equal((focused()[0].payload as { owner: unknown }).owner, 'jeun')
})

test('a window that is gone gets nothing, and nothing is kept', async () => {
  const target = { kind: 'reply', messageId: 'm9' }
  const parent = win(false)

  windows.push(parent)
  stopped(parent, target)
  parent.destroy()
  await click()
  assert.deepEqual(sent, [])
  assert.deepEqual(opened, [])
  assert.deepEqual(switchedTo, [])
})

test('the focused window suppresses only the conversation it is showing', () => {
  const here = win(true)

  windows.push(here)
  setVisibleSessions(here.webContents as never, ['sess-1'])
  stopped(here, { kind: 'reply', messageId: 'm1' })
  assert.equal(FakeNotification.shown.length, 0)
  setVisibleSessions(here.webContents as never, ['sess-2'])
  stopped(here, { kind: 'reply', messageId: 'm1' })
  assert.equal(FakeNotification.shown.length, 1)
})

test('two conversations in two windows: only what the focused one shows is silenced', () => {
  const front = win(true)
  const back = win(false)
  const stop = (sessionId: string) => notifyAgentStopped({ title: sessionId, body: '', sessionId })

  windows.push(front, back)
  setVisibleSessions(front.webContents as never, ['a', 'b'])
  setVisibleSessions(back.webContents as never, ['c'])
  stop('a')
  stop('b')
  stop('c')
  const mention = { title: 'mention', body: '', sessionId: 'c', messageId: 'two-windows' }

  notifyMention(mention)
  notifyMention(mention)
  assert.deepEqual(
    FakeNotification.shown.map((n) => n.options.title),
    ['c', 'mention'],
  )
  // A reload forgets what that window showed until it reports again.
  front.webContents.navigate()
  stop('a')
  // With no window in front, everything is announced.
  windows.shift()
  stop('c')
  assert.equal(FakeNotification.shown.length, 4)
})

test('mentions are announced once, the latest 500 remembered', () => {
  const behind = win(false)

  windows.push(behind)
  const mention = (id: string) =>
    notifyMention({
      messageId: id,
      title: 't',
      body: 'b',
      sessionId: 'c',
      parentWindow: behind as never,
    })

  mention('first')
  mention('first')
  assert.equal(FakeNotification.shown.length, 1)
  for (let i = 0; i < 500; i++) mention(`m-${String(i)}`)
  mention('first')
  assert.equal(FakeNotification.shown.length, 502)
})

test('Bot posts follow focus, account, silence, mention and burst rules across windows', async (t) => {
  const { notifyBotPost } = await import('./notify.ts')
  const front = win(true)
  const titles = () => FakeNotification.shown.map((n) => n.options.title)
  const chat = {
    owner: account,
    teamId: 'a',
    sessionId: 'bot-chat',
    body: '',
    parentWindow: front as never,
  }
  const post = (activitySeq: number, sessionId = chat.sessionId) =>
    notifyBotPost({ ...chat, sessionId, activitySeq, title: `post ${String(activitySeq)}` })
  const mention = (messageId: string, byBot: boolean) =>
    notifyMention({ ...chat, messageId, byBot, title: messageId })

  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  windows.push(front)
  setVisibleSessions(front.webContents as never, ['bot-chat'])
  post(1)
  setVisibleSessions(front.webContents as never, [])
  setSilencedUntil('manual')
  post(1)
  setSilencedUntil(null)
  account = 'another'
  post(1)
  account = chat.owner
  post(2)
  post(2)
  post(3)
  mention('by-bot', true)
  mention('by-person', false)
  assert.deepEqual(titles(), ['post 2', 'by-person'])
  FakeNotification.shown[0].emit('click')
  assert.equal((focused()[0].payload as { sessionId: string }).sessionId, chat.sessionId)
  t.mock.timers.tick(20_000)
  post(3)
  post(4)
  assert.deepEqual(titles(), ['post 2', 'by-person', 'post 4'])
  t.mock.timers.tick(20_000)
  mention('bot-first', true)
  post(5)
  assert.deepEqual(titles(), ['post 2', 'by-person', 'post 4', 'bot-first'])
  for (let i = 0; i < 10; i++) post(1, `other-${String(i)}`)
  assert.equal(FakeNotification.shown.length, 10)
})

test('while silenced only a Bot waiting is told, and nothing held back comes later', () => {
  const behind = win(false)

  windows.push(behind)
  const tell = (kind: string) =>
    notifyAgentStopped({
      title: kind,
      body: '',
      sessionId: 'c',
      kind,
      parentWindow: behind as never,
    })
  const mention = {
    messageId: 'silenced',
    title: 'mention',
    body: '',
    sessionId: 'c',
    parentWindow: behind as never,
  }
  const titles = () => FakeNotification.shown.map((n) => n.options.title)

  setSilencedUntil(new Date(Date.now() + 3_600_000).toISOString())
  tell('finished')
  tell('failed')
  notifyMention(mention)
  tell('needs_you')
  assert.deepEqual(titles(), ['needs_you'])
  setSilencedUntil(new Date(Date.now() - 1).toISOString())
  notifyMention(mention)
  assert.deepEqual(titles(), ['needs_you'])
  tell('finished')
  assert.deepEqual(titles(), ['needs_you', 'finished'])
})
