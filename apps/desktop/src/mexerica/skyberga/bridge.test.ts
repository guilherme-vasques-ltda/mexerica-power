import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  busySessionReply,
  createSkybergaFixtures,
  createV12Fixtures,
  FIXTURE_NOW,
} from '../../../../../packages/skyberga/src/fixtures.ts'
import { CROP_TTL_MS, isSessionSnapshot } from '../../../../../packages/skyberga/src/v1.3.ts'

import { acceptSnapshot, scopeOf, testWithConsent } from './bridge.ts'
import { createMemoryBridge } from './memory-bridge.ts'
import { createMemorySettingsBridge } from './memory-settings.ts'

import type { SessionSnapshot } from './bridge.ts'

const fixtures = createSkybergaFixtures(FIXTURE_NOW) as Record<string, SessionSnapshot>
const at = (ms: number) => () => FIXTURE_NOW + ms

test('only snapshots that move forward are kept', () => {
  const current = { ...fixtures.observing, generation: 3, revision: 5 }

  assert.equal(acceptSnapshot(null, current), current)
  assert.equal(acceptSnapshot(current, { ...fixtures.idle, generation: 2, revision: 9 }), current)
  assert.equal(acceptSnapshot(current, { ...fixtures.idle, generation: 3, revision: 5 }), current)
  assert.equal(acceptSnapshot(current, { ...fixtures.idle, generation: 3, revision: 4 }), current)
  assert.equal(acceptSnapshot(current, { ...fixtures.idle, revision: 6 }).state, 'idle')
  assert.equal(acceptSnapshot(current, { ...fixtures.idle, generation: 4 }).state, 'idle')
  // Main owns the session: a new one replaces the old, whatever its counters.
  assert.equal(
    acceptSnapshot(current, { ...fixtures.idle, sessionId: 'other', generation: 1 }).sessionId,
    'other',
  )
})

test('anything that is not a valid snapshot is dropped', () => {
  const current = fixtures.idle

  assert.equal(acceptSnapshot(current, null), current)
  assert.equal(acceptSnapshot(current, { ...fixtures.acting, mode: 'show' }), current)
  assert.equal(acceptSnapshot(current, { ...fixtures.idle, revision: 9, key: 'x' }), current)
  assert.equal(acceptSnapshot(null, { state: 'idle' }), null)
})

test('a session starts in Show me, and a second one is refused without a name', async () => {
  const bridge = createMemoryBridge()
  const first = await bridge.command({ type: 'start', conversationId: 'conversation-1' })

  assert.ok(first.ok)
  assert.equal(first.snapshot.state, 'idle')
  assert.equal(first.snapshot.mode, 'show')
  assert.ok(isSessionSnapshot(first.snapshot))
  assert.deepEqual(
    await bridge.command({ type: 'start', conversationId: 'conversation-2' }),
    busySessionReply,
  )
})

test('a command for another generation or session does nothing', async () => {
  const bridge = createMemoryBridge(fixtures.observing)
  const scope = scopeOf(fixtures.observing)

  assert.deepEqual(await bridge.command({ ...scope, generation: 2, type: 'stop' }), {
    ok: false,
    error: 'stale_generation',
  })
  assert.deepEqual(await bridge.command({ ...scope, sessionId: 'other', type: 'stop' }), {
    ok: false,
    error: 'invalid_command',
  })
  assert.equal(bridge.current(), fixtures.observing)
})

test('every snapshot the controller publishes is valid and reaches the listeners', async () => {
  const bridge = createMemoryBridge(fixtures.observing)
  const seen: SessionSnapshot[] = []
  const stop = bridge.onSnapshot((snapshot) => seen.push(snapshot))

  await bridge.command({ ...scopeOf(fixtures.observing), type: 'setMode', mode: 'act' })
  const paused = await bridge.command({ ...scopeOf(fixtures.observing), type: 'pause' })

  assert.ok(paused.ok)
  await bridge.command({ ...scopeOf(paused.snapshot), type: 'resume' })
  await bridge.command({ ...scopeOf(paused.snapshot), type: 'beginPointing' })
  stop()
  assert.deepEqual(
    seen.map((snapshot) => snapshot.state),
    ['observing', 'paused_human', 'observing', 'pointing'],
  )
  for (const snapshot of seen) assert.ok(isSessionSnapshot(snapshot), snapshot.state)
  assert.equal(seen[0].mode, 'act')
})

test('releasing the pointing shortcut never resumes: the session waits for Resume', async () => {
  const bridge = createMemoryBridge(fixtures.pointing)
  const reply = await bridge.command({ ...scopeOf(fixtures.pointing), type: 'endPointing' })

  assert.ok(reply.ok)
  assert.equal(reply.snapshot.state, 'paused_human')
  assert.equal(reply.snapshot.pauseReason, 'pointingEnded')
})

test('Resume is refused while the cause of the pause remains', async () => {
  for (const [name, error] of [
    ['secure_input', 'secure_input'],
    ['tap_lost', 'tap_lost'],
    ['tunnel_lost', 'comm_error'],
  ] as const) {
    const bridge = createMemoryBridge(fixtures[name])

    assert.deepEqual(await bridge.command({ ...scopeOf(fixtures[name]), type: 'resume' }), {
      ok: false,
      error,
    })
    assert.equal(bridge.current()?.state, 'paused_human')
  }
})

test('an approval counts once, for its own ticket, before it expires', async () => {
  const pending = fixtures.awaiting_approval
  const answer = { ...scopeOf(pending), type: 'respondApproval', decision: 'approve' } as const
  const fresh = createMemoryBridge(pending, { now: at(19_999) })

  assert.deepEqual(await fresh.command({ ...answer, ticketId: 'another-ticket' }), {
    ok: false,
    error: 'approval_invalid',
  })
  const approved = await fresh.command({ ...answer, ticketId: 'ticket-demo' })

  assert.ok(approved.ok)
  assert.equal(approved.snapshot.state, 'acting')
  assert.deepEqual(await fresh.command({ ...answer, ticketId: 'ticket-demo' }), {
    ok: false,
    error: 'approval_invalid',
  })

  const late = createMemoryBridge(pending, { now: at(20_000) })

  assert.deepEqual(await late.command({ ...answer, ticketId: 'ticket-demo' }), {
    ok: false,
    error: 'approval_expired',
  })
  assert.equal(late.current()?.state, 'error')
  assert.equal(late.current()?.error, 'approval_expired')
})

test('declining pauses the session and nothing is done', async () => {
  const pending = fixtures.awaiting_approval
  const bridge = createMemoryBridge(pending, { now: at(1000) })
  const reply = await bridge.command({
    ...scopeOf(pending),
    type: 'respondApproval',
    ticketId: 'ticket-demo',
    decision: 'deny',
  })

  assert.ok(reply.ok)
  assert.equal(reply.snapshot.pauseReason, 'approvalDeclined')
  assert.ok(reply.snapshot.generation > pending.generation, 'the old generation is revoked')
})

test('a crop is confirmed only within its 60 seconds, and is erased either way', async () => {
  const pending = fixtures.confirming_crop
  const confirm = {
    ...scopeOf(pending),
    type: 'confirmPointingCrop',
    selectionId: 'selection-demo',
    confirmed: true,
  } as const
  const inTime = createMemoryBridge(pending, { now: at(CROP_TTL_MS - 1) })
  const late = createMemoryBridge(pending, { now: at(CROP_TTL_MS) })

  assert.ok((await inTime.command(confirm)).ok)
  assert.equal(inTime.current()?.selection, null)
  assert.deepEqual(await late.command(confirm), { ok: false, error: 'cancelled' })
  assert.equal(late.current()?.selection, null)
  assert.equal(late.commands.length, 1)
})

// Regression (B.1 item 6): a connection test went out with the consent switch off.
test('without consent a connection test is answered here, and nothing is called', async () => {
  for (const source of ['cloud', 'byok'] as const) {
    const called: string[] = []
    const bridge = {
      testConnection: (asked: 'cloud' | 'byok') => {
        called.push(asked)

        return Promise.resolve({ ok: true as const, latencyMs: 1 })
      },
    }
    const decision = { source, availability: 'available' as const }

    assert.deepEqual(
      await testWithConsent(bridge, { decision: { ...decision, consent: false } }, source),
      { ok: false, reason: 'consent_required' },
    )
    assert.deepEqual(called, [], 'no call left the renderer')
    assert.equal(
      (await testWithConsent(bridge, { decision: { ...decision, consent: true } }, source)).ok,
      true,
    )
    assert.deepEqual(called, [source], 'with consent, one call, to the source that was asked')
  }
})

// Regression (B.1 item 1): the settings bridge used to take the key as an argument.
test('the settings stand-in never sees a key: its window only says whether one was saved', async () => {
  const saving = createMemorySettingsBridge({}, { keyPrompt: () => Promise.resolve('saved') })
  const cancelling = createMemorySettingsBridge(
    {},
    { keyPrompt: () => Promise.resolve('cancelled') },
  )

  assert.equal(saving.openKeyPrompt.length, 0, 'the window takes nothing from the page')
  assert.equal('saveKey' in saving, false)
  const saved = await saving.openKeyPrompt()

  assert.equal(saved.saved, true)
  assert.equal(saved.settings.keySaved, true)
  assert.deepEqual(Object.keys(saved).sort(), ['saved', 'settings'])
  const cancelled = await cancelling.openKeyPrompt()

  assert.equal(cancelled.saved, false)
  assert.equal(cancelled.settings.keySaved, false)
  // Saving a key calls no source, and with consent off the stand-in refuses a test, as main does.
  assert.deepEqual(await saving.testConnection('byok'), { ok: false, reason: 'consent_required' })
})

// ---- Contract 1.2: the stand-in keeps the three modes as main would.
test('the stand-in changes mode as asked, keeps every snapshot valid, and drops old evidence', async () => {
  const v12 = createV12Fixtures(FIXTURE_NOW).snapshots as Record<string, SessionSnapshot>
  const bridge = createMemoryBridge(v12.background_verified)
  const scope = scopeOf(v12.background_verified)
  const seen: SessionSnapshot[] = []

  bridge.onSnapshot((snapshot) => seen.push(snapshot))
  for (const mode of ['act', 'background', 'show', 'background'] as const) {
    const reply = await bridge.command({ ...scope, type: 'setMode', mode })

    assert.ok(reply.ok)
    assert.equal(reply.snapshot.mode, mode)
    assert.ok(isSessionSnapshot(reply.snapshot), mode)
    // What was checked belonged to the action before the change, in the mode before it.
    assert.equal('verified' in reply.snapshot, false)
    assert.equal('observedSummary' in reply.snapshot, false)
  }
  assert.deepEqual(
    seen.map((snapshot) => snapshot.mode),
    ['act', 'background', 'show', 'background'],
  )
  assert.ok(seen.every((snapshot, index) => snapshot.revision > (seen[index - 1]?.revision ?? 0)))
})

test('in the stand-in an approval given in Background goes on in Background', async () => {
  const pending = createV12Fixtures(FIXTURE_NOW).snapshots.background_approval as SessionSnapshot
  const { ticketId } = (pending as Extract<SessionSnapshot, { state: 'awaiting_approval' }>)
    .approval
  const answer = { ...scopeOf(pending), type: 'respondApproval', ticketId, decision: 'approve' }
  const later = { now: () => FIXTURE_NOW + 1000 }
  const approved = await createMemoryBridge(pending, later).command(answer as never)

  assert.ok(approved.ok)
  assert.equal(approved.snapshot.state, 'acting')
  assert.equal(approved.snapshot.mode, 'background', 'never raised to Act by an approval')
  assert.ok(isSessionSnapshot(approved.snapshot))
  // And with a question pending, going to the other mode that acts changes nothing by itself.
  const held = createMemoryBridge(pending, later)
  const moved = await held.command({ ...scopeOf(pending), type: 'setMode', mode: 'act' })

  assert.ok(moved.ok)
  assert.equal(moved.snapshot.mode, 'background')
  assert.equal(moved.snapshot.state, 'awaiting_approval')
  const back = await held.command({ ...scopeOf(pending), type: 'setMode', mode: 'show' })

  assert.ok(back.ok)
  assert.equal(back.snapshot.mode, 'show')
  assert.ok(back.snapshot.generation > pending.generation, 'what was pending is revoked')
})

test('the settings stand-in uses a key Mexerica holds only when asked, and only with consent', async () => {
  for (const source of ['gemini', 'openai'] as const) {
    const reuse = `${source}ReuseMexericaKey` as const
    const found = { [`${source}MexericaKeyAvailable`]: true }
    const settings = createMemorySettingsBridge({ enabled: true, ...found })

    // Chosen with consent: finding the key is not using it.
    await settings.update({ consent: true })
    assert.equal((await settings.update({ source })).decision.availability, 'missing_key')
    assert.notEqual(settings.current()[reuse], true)
    // Asked for: in use, with that source's own model.
    const using = await settings.update({ [reuse]: true })

    assert.equal(using.decision.availability, 'available')
    assert.equal(using.decision.source, source)
    assert.equal(using[reuse], true)
    // Stopped: no key again, and no other source in its place.
    const stopped = await settings.update({ [reuse]: false })

    assert.equal(stopped.decision.availability, 'missing_key')
    assert.equal(stopped.decision.source, source)
    // Without consent the request is refused whole and nothing changes.
    await settings.update({ consent: false })
    await assert.rejects(settings.update({ [reuse]: true }), TypeError)
    await assert.rejects(settings.update({ [reuse]: true, consent: false }), TypeError)
    assert.notEqual(settings.current()[reuse], true)
    // Each key window sets its own source's key and no other.
    const other = source === 'gemini' ? 'openai' : 'gemini'
    const saved = await settings.openKeyPrompt(source)

    assert.equal(saved.settings[`${source}KeySaved`], true)
    assert.notEqual(saved.settings[`${other}KeySaved`], true)
    assert.notEqual(saved.settings.keySaved, true)
  }
})
