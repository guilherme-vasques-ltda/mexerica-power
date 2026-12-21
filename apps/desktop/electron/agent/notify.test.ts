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
const win = (focused: boolean) => ({
  isFocused: () => focused,
  webContents: {
    isDestroyed: () => false,
    send: (channel: string, payload: unknown) => void sent.push({ channel, payload }),
  },
})
let raised = true
const focusTargets: unknown[] = []
const stillValid: ((() => boolean) | undefined)[] = []
const windows: ReturnType<typeof win>[] = []
let account = 'jeun'
let switching = true
const opened: string[] = []
const switchedTo: string[] = []
let notifyComputerShared: typeof import('./notify.ts').notifyComputerShared
let notifyAgentStopped: typeof import('./notify.ts').notifyAgentStopped
let notifyMention: typeof import('./notify.ts').notifyMention

before(async () => {
  mock.module('electron', {
    namedExports: {
      BrowserWindow: { getAllWindows: () => windows },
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
      openNotificationTarget: async (payload: unknown, valid?: () => boolean) => {
        focusTargets.push(payload)
        stillValid.push(valid)
      },
    },
  })
  mock.module('../window-raise.ts', { namedExports: { raiseWindow: () => raised } })
  ;({ notifyComputerShared, notifyAgentStopped, notifyMention } = await import('./notify.ts'))
})
beforeEach(() => {
  FakeNotification.shown.length = 0
  opened.length = 0
  switchedTo.length = 0
  account = 'jeun'
  switching = true
  windows.length = 0
  sent.length = 0
  focusTargets.length = 0
  stillValid.length = 0
  raised = true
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

const stopped = (parent: ReturnType<typeof win>, target?: unknown) =>
  notifyAgentStopped({
    title: 'Done',
    body: 'All set',
    sessionId: 'sess-1',
    teamId: 'team-a',
    target,
    parentWindow: parent as never,
  })
const click = async () => {
  FakeNotification.shown.at(-1)?.emit('click')
  await new Promise((resolve) => setImmediate(resolve))
}

const seqOf = (payload: unknown) => (payload as { clickSeq: number }).clickSeq

test('a click always goes through the queue, with the whole target and its order', async () => {
  const target = { kind: 'approval', toolCallId: 'call_1', messageId: 'm1' }
  const parent = win(false)

  windows.push(parent)
  stopped(parent, target)
  await click()
  // A live window with no listener yet still gets it: the queue holds it until the renderer acks.
  assert.deepEqual(sent, [])
  assert.deepEqual(focusTargets, [
    {
      sessionId: 'sess-1',
      teamId: 'team-a',
      target,
      clickSeq: seqOf(focusTargets[0]),
      owner: 'jeun',
    },
  ])
  assert.ok(Number.isInteger(seqOf(focusTargets[0])) && seqOf(focusTargets[0]) > 0)
  await click()
  assert.ok(seqOf(focusTargets[1]) > seqOf(focusTargets[0]))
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
    parentWindow: parent as never,
  })
  await click()
  assert.deepEqual((focusTargets[0] as { target: unknown }).target, {
    kind: 'mention',
    messageId: 'post-1',
  })
})

test('a target the app could not have written is dropped, so the click is the old one', async () => {
  const parent = win(false)

  windows.push(parent)
  for (const bad of [
    { kind: 'approval', toolCallId: 'x'.repeat(201) },
    { kind: 'nope', messageId: 'a' },
    { kind: 'reply', messageId: 'a b' },
    'reply',
  ]) {
    focusTargets.length = 0
    stopped(parent, bad)
    await click()
    assert.equal((focusTargets[0] as { target?: unknown }).target, undefined)
  }
})

test('after an account switch the target opens as the account it was raised for', async () => {
  const target = { kind: 'question', toolCallId: 'call_2' }
  const parent = win(false)

  windows.push(parent)
  stopped(parent, target)
  account = 'other'
  await click()
  assert.deepEqual(switchedTo, ['jeun'])
  assert.deepEqual(focusTargets, [
    {
      sessionId: 'sess-1',
      teamId: 'team-a',
      target,
      clickSeq: seqOf(focusTargets[0]),
      owner: 'jeun',
    },
  ])
  assert.deepEqual(sent, [])
})

test('the account is brought back also when the notification names no team', async () => {
  const parent = win(false)

  windows.push(parent)
  notifyAgentStopped({ title: 'a', body: 'b', sessionId: 's', parentWindow: parent as never })
  account = 'other'
  await click()
  assert.deepEqual(switchedTo, ['jeun'])
  assert.equal(focusTargets.length, 1)
})

test('a click whose account is not back by delivery is dropped, never given to another', async () => {
  const parent = win(false)

  windows.push(parent)
  stopped(parent, { kind: 'reply', messageId: 'm9' })
  account = 'other'
  switching = false
  await click()
  assert.deepEqual(switchedTo, ['jeun'])
  assert.deepEqual(focusTargets, [])
})

test('a click carries the account it was raised for, and none is delivered without one', async () => {
  const parent = win(false)

  windows.push(parent)
  stopped(parent, { kind: 'reply', messageId: 'm9' })
  await click()
  assert.equal((focusTargets[0] as { owner: unknown }).owner, 'jeun')
  focusTargets.length = 0
  account = null as unknown as string
  stopped(parent, { kind: 'reply', messageId: 'm9' })
  await click()
  assert.deepEqual(focusTargets, [])
})

test('a queued click is dropped if the account changes before it is delivered', async () => {
  const parent = win(false)

  windows.push(parent)
  stopped(parent, { kind: 'reply', messageId: 'm9' })
  await click()
  assert.equal(focusTargets.length, 1)
  assert.equal(stillValid[0]?.(), true)
  account = 'other'
  assert.equal(stillValid[0]?.(), false)
})

test('a closed or reopening window gets the target through the queue', async () => {
  const target = { kind: 'reply', messageId: 'm9' }

  windows.push(win(false))
  stopped(win(false), target)
  raised = false
  await click()
  assert.equal(focusTargets.length, 1)
  focusTargets.length = 0
  notifyAgentStopped({ title: 'a', body: 'b', sessionId: 's', teamId: 'team-a', target })
  await click()
  assert.equal(focusTargets.length, 1)
})

test('a focused window still suppresses the notification', () => {
  const here = win(true)

  windows.push(here)
  stopped(here, { kind: 'reply', messageId: 'm1' })
  assert.equal(FakeNotification.shown.length, 0)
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

test('no more than 50 notifications are kept alive', () => {
  const behind = win(false)

  windows.push(behind)
  for (let i = 0; i < 60; i++) stopped(behind)
  assert.equal(FakeNotification.shown.length, 60)
})
