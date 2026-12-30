// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'

import { RESULT_LEASE_MS, STEP_RESULT_IPC } from '../../../../shared/mexerica/skyberga-result.ts'
import { createSkybergaPreloadApi } from '../../../preload-parts/skyberga.ts'

import { resultDelivery } from './result-delivery.ts'
import { sameGrant } from './safety-gate.ts'
import { desktopRequest } from './session-link.ts'

import type { StepResult } from '../../../../shared/mexerica/skyberga-result.ts'
import type { WebContents } from 'electron'
import type { TestContext } from 'node:test'

const owner = { userId: 'owner', conversationId: 'chat', deviceId: 'computer' }
const grant = { ...owner, sessionId: 'session', generation: 2, mode: 'act' as const }
const question = { grant, turnId: 'turn', messageId: 'question', work: 'job' }
const receiptId = '00000000-0000-4000-8000-000000000001'
const base = { owner, teamId: 'team' }
const notice = { ...base, op: 'steps-result', ...question }

function deferredPermission() {
  let resolve!: (allowed: boolean) => void
  const promise = new Promise<boolean>((accept) => {
    resolve = accept
  })

  return { promise, resolve }
}

function rig(t: TestContext, pointer?: boolean, panel = false) {
  const binding = { ...owner, teamId: 'team' }
  const session = new AbortController()
  const job = new AbortController()
  const events = Object.assign(new EventEmitter(), {
    invoke: () => assert.fail('no request from the renderer'),
  })
  const api = createSkybergaPreloadApi(events, true)!
  const shown: (StepResult | null)[] = []
  const off = api.host.onStepResult((entry) => shown.push(entry))
  const frame = {
    url: 'app://./index.html',
    send: (name: string, value: unknown) => events.emit(name, {}, value),
  }
  const window = { mainFrame: frame, isDestroyed: () => false }
  const source = window as unknown as WebContents
  const panelShown: unknown[] = []
  const panelFrame = {
    url: 'app://./hud.html',
    send: (_name: string, value: unknown) => panelShown.push(value),
  }
  const hud = { mainFrame: panelFrame, isDestroyed: () => false } as unknown as WebContents
  const panelRequest = new AbortController()
  const state = {
    ready: true,
    sender: source,
    binding,
    owner,
    access: (): Promise<boolean | 'offline'> => Promise.resolve(true),
    finished: false,
    missing: false,
    checks: 0,
  }
  const host = {
    active: () => (state.owner.conversationId === binding.conversationId ? state.binding : null),
    current: () => state.ready,
    controller: { grant: () => grant, signalFor: () => session.signal },
    resultTarget(_binding: typeof binding, messageId: string) {
      if (!panel) return
      if (messageId !== 'question' || panelRequest.signal.aborted) return null

      return { sender: hud, signal: panelRequest.signal }
    },
  }
  const delivery = resultDelivery(
    host,
    (sender) => ({
      url: sender === hud ? panelFrame.url : frame.url,
      owner: () => state.owner,
      approvalFocused: () => false,
    }),
    () => state.sender,
    async (scope, message) => {
      assert.equal(scope, binding)
      assert.equal(message, 'question')
      state.checks++

      return state.access()
    },
  )

  t.after(() => {
    delivery.dispose()
    off()
  })
  const steps = {
    result: (key: typeof question) => {
      if (state.missing) return
      if (
        !sameGrant(key.grant, grant) ||
        key.work !== 'job' ||
        key.turnId !== 'turn' ||
        key.messageId !== 'question' ||
        job.signal.aborted
      )
        return null

      return {
        signal: job.signal,
        receiptId,
        read: () =>
          state.finished
            ? { status: 'finished', lines: [{ action: 'save', outcome: 'saved' }] }
            : { status: 'running', lines: [] },
      }
    },
    wait: () => assert.fail('no report read'),
    start: () => assert.fail('no step started'),
  }
  const request = desktopRequest({
    runtime: host,
    binding: host.active,
    current: host.current,
    steps,
    pointer,
    showResult: delivery.show,
    cloudConsent: () => false,
  } as unknown as Parameters<typeof desktopRequest>[0])

  return {
    state,
    session,
    job,
    events,
    frame,
    window,
    request,
    shown,
    off,
    panelShown,
    panelRequest,
  }
}

test('a dedicated request reaches only its HUD and disappears when the panel changes request', async (t) => {
  const { request, shown, panelShown, panelRequest } = rig(t, true, true)

  assert.equal(await request(notice), true)
  await setImmediate()
  assert.match(JSON.stringify(panelShown), /"messageId":"question"/u)
  assert.match(JSON.stringify(panelShown), new RegExp(receiptId, 'u'))
  assert.deepEqual(shown, [])
  panelRequest.abort()
  assert.equal(panelShown.at(-1), null)
  assert.equal(await request(notice), false)
  assert.deepEqual(shown, [])
})

test('a pending access check cannot show a result after the HUD changes request', async (t) => {
  const { request, state, panelShown, panelRequest, shown } = rig(t, true, true)
  const access = deferredPermission()

  state.access = () => access.promise
  assert.equal(await request(notice), true)
  panelRequest.abort()
  access.resolve(true)
  await setImmediate()
  assert.deepEqual(panelShown, [])
  assert.deepEqual(shown, [])
  assert.equal(await request(notice), false)
})

test('the HUD only recovers after a fresh access check and closes when the session ends', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { request, state, session, panelShown, shown } = rig(t, true, true)

  assert.equal(await request(notice), true)
  await setImmediate()
  assert.equal(panelShown.length, 1)
  state.access = async () => 'offline'
  t.mock.timers.tick(1500)
  await setImmediate()
  assert.equal(panelShown.at(-1), null)
  const fresh = deferredPermission()

  state.access = () => fresh.promise
  state.finished = true
  t.mock.timers.tick(RESULT_LEASE_MS / 2)
  await setImmediate()
  assert.equal(panelShown.at(-1), null)
  fresh.resolve(true)
  await setImmediate()
  assert.match(JSON.stringify(panelShown.at(-1)), /"outcome":"saved"/u)
  const revoke = deferredPermission()

  state.access = () => revoke.promise
  t.mock.timers.tick(RESULT_LEASE_MS / 2)
  await setImmediate()
  revoke.resolve(false)
  await setImmediate()
  assert.equal(panelShown.at(-1), null)
  state.access = async () => true
  assert.equal(await request(notice), true)
  await setImmediate()
  session.abort()
  assert.equal(panelShown.at(-1), null)
  assert.deepEqual(shown, [])
})

test('a host without pointer support still offers addressed steps and results', async (t) => {
  const { request } = rig(t, false)

  assert.deepEqual(await request({ ...base, op: 'status' }), {
    grant,
    cloudConsent: false,
    steps: true,
    recipients: true,
    pointer: false,
    stepResult: 1,
  })
})

test('only the trusted app sees progress and the final answer; loss of access clears it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { state, request, shown } = rig(t)

  assert.deepEqual(await request({ ...base, op: 'status' }), {
    grant,
    cloudConsent: false,
    steps: true,
    recipients: true,
    pointer: true,
    stepResult: 1,
  })
  assert.equal(await request(notice), true)
  await setImmediate()
  assert.equal(shown.length, 1)
  assert.equal(shown[0]?.status, 'running')
  assert.equal(shown[0]?.receiptId, undefined)
  state.finished = true
  t.mock.timers.tick(1500)
  await setImmediate()
  assert.deepEqual(shown[1]?.lines, [{ action: 'save', outcome: 'saved' }])
  assert.equal(shown[1]?.messageId, 'question')
  state.access = async () => false
  t.mock.timers.tick(RESULT_LEASE_MS)
  await setImmediate()
  assert.equal(shown[2], null)
  t.mock.timers.tick(RESULT_LEASE_MS)
  assert.equal(state.checks, 3)
})

test('no record is not a failed step, and a stopped session removes the notice', async (t) => {
  const { state, session, request, shown } = rig(t)

  state.missing = true
  await request(notice)
  await setImmediate()
  assert.equal(shown[0]?.status, 'unknown')
  assert.deepEqual(shown[0]?.lines, [])
  session.abort()
  assert.equal(shown[1], null)
})

test('another chat hides the result without querying it; returning checks access before showing it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { request, state, shown } = rig(t)

  state.finished = true
  await request(notice)
  await setImmediate()
  assert.equal(shown[0]?.status, 'finished')
  state.owner = { ...owner, conversationId: 'elsewhere' }
  t.mock.timers.tick(10_000)
  await setImmediate()
  assert.equal(shown[1], null)
  assert.equal(state.checks, 1)
  state.owner = owner
  t.mock.timers.tick(1500)
  await setImmediate()
  assert.equal(state.checks, 2)
  assert.equal(shown[2]?.status, 'finished')
  state.owner = { ...owner, conversationId: 'elsewhere' }
  t.mock.timers.tick(10_000)
  await setImmediate()
  state.access = () => Promise.resolve(false)
  state.owner = owner
  t.mock.timers.tick(1500)
  await setImmediate()
  assert.equal(state.checks, 3)
  assert.equal(shown.at(-1), null)
  state.access = () => Promise.resolve(true)
  t.mock.timers.tick(30_000)
  await setImmediate()
  assert.equal(state.checks, 3)
  assert.equal(shown.at(-1), null)
})

test('a temporary outage clears the old result; only a fresh check can show the final state', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { request, state, shown } = rig(t)

  await request(notice)
  await setImmediate()
  state.access = () => Promise.resolve('offline')
  t.mock.timers.tick(1500)
  await setImmediate()
  assert.equal(shown[1], null)
  state.finished = true
  state.access = () => Promise.resolve(true)
  t.mock.timers.tick(RESULT_LEASE_MS / 2)
  await setImmediate()
  assert.equal(shown[2]?.status, 'finished')
  assert.equal(state.checks, 3)
})

test('a job replaced while another conversation is active never comes back', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { request, state, shown, job } = rig(t)

  await request(notice)
  await setImmediate()
  state.owner = { ...owner, conversationId: 'elsewhere' }
  t.mock.timers.tick(1500)
  await setImmediate()
  job.abort()
  state.owner = owner
  t.mock.timers.tick(30_000)
  await setImmediate()
  assert.equal(state.checks, 1)
  assert.equal(shown.at(-1), null)
})

test('access granted after leaving a conversation cannot be reused on return', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { request, state, shown } = rig(t)
  let finish!: (ok: boolean) => void

  state.access = () =>
    new Promise<boolean>((resolve) => {
      finish = resolve
    })
  await request(notice)
  state.owner = { ...owner, conversationId: 'elsewhere' }
  finish(true)
  await setImmediate()
  assert.deepEqual(shown, [])
  state.access = () => Promise.resolve(false)
  state.owner = owner
  t.mock.timers.tick(1500)
  await setImmediate()
  assert.equal(state.checks, 2)
  assert.deepEqual(shown, [])
})

test('a changed team, target or grant, or extra command never reaches a result', async (t) => {
  const { request, shown, state } = rig(t)

  for (const patch of [
    { teamId: 'other' },
    { owner: { ...owner, userId: 'other' } },
    { steps: [] },
    { work: 'other' },
    { turnId: 'other' },
    { messageId: 'other' },
    { work: undefined },
    { grant: { ...grant, generation: 3 } },
    { grant: { ...grant, sessionId: 'other' } },
    { owner: { ...owner, deviceId: 'other' } },
    { owner: { ...owner, conversationId: 'other' } },
  ])
    assert.ok(!(await request({ ...notice, ...patch })))
  assert.equal(state.checks, 0)
  assert.deepEqual(shown, [])
})

for (const change of ['stop', 'drop', 'user', 'tab', 'frame', 'source', 'generation', 'access']) {
  test(`the reply to a pending check cannot outlive a change of ${change}`, async (t) => {
    const { state, job, session, request, shown, window } = rig(t)
    let finish!: (ok: boolean) => void
    const pending = new Promise<boolean>((resolve) => {
      finish = resolve
    })

    state.access = () => pending
    await request(notice)
    assert.equal(state.checks, 1)
    if (change === 'stop') session.abort()
    if (change === 'drop') job.abort()
    if (change === 'user') state.owner = { ...owner, userId: 'other' }
    if (change === 'tab') state.binding = { ...state.binding, conversationId: 'other' }
    if (change === 'frame') window.mainFrame = { ...window.mainFrame }
    if (change === 'source') state.sender = {} as WebContents
    if (change === 'generation') state.ready = false
    finish(change !== 'access')
    await setImmediate()
    assert.deepEqual(shown, [])
  })
}

test('a replaced job closes immediately and the preload drops unrecognized updates', async (t) => {
  const { job, request, shown, events, off } = rig(t)

  await request(notice)
  await setImmediate()
  assert.equal(shown.length, 1)
  events.emit(STEP_RESULT_IPC, {}, { ...shown[0], screen: {} })
  assert.equal(shown.length, 1)
  job.abort()
  assert.equal(shown[1], null)
  off()
  events.emit(STEP_RESULT_IPC, {}, shown[0])
  assert.equal(shown.length, 2)
})
