// One-time reminders against a real backend and MongoDB, with faults: a backend down at the due
// time, a crash between save and ack, and a conversation that cannot receive it. No Desktop or
// agent runtime: a reminder is delivered without a Bot turn.
import { resolve } from 'node:path'

import { runOnBareBackend } from './bare-backend.ts'
import { stop, until } from './processes.ts'

import type { Json } from './bare-backend.ts'

// The root has no mongodb package; the backend's is the one the stack under test uses.
const { ObjectId } = (await import(
  resolve(import.meta.dirname, '../../apps/backend/node_modules/mongodb')
)) as typeof import('mongodb')

const SWEEP_WAIT_MS = 35_000
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const inSeconds = (n: number) => new Date(Date.now() + n * 1000).toISOString()

await runOnBareBackend(
  'Reminders',
  async ({ userId, sessionId, db, backend, startBackend, call, count, check }) => {
    const conversations = db.collection('agent_conversations')
    const messages = db.collection('agent_messages')
    const reminders = db.collection('agent_reminders')
    const saved = (id: string) =>
      messages.countDocuments({ sessionId, messageId: `reminder-${id}` })
    const state = (id: string) => call('GET', `/agent/reminders/${id}`)
    const delivered = async (id: string) => (await state(id)).status === 'delivered'
    const create = (dueAt: string, extra: object = {}) =>
      call('POST', '/agent/reminders', { sessionId, text: 'stand up', dueAt, ...extra })
    const dueNow = (id: string, extra: object = {}) => {
      const past = new Date(Date.now() - 1000)

      return reminders.updateOne(
        { _id: new ObjectId(id) },
        { $set: { dueAt: past, nextAttemptAt: past, ...extra } },
      )
    }

    // 1. On time, in a zone, with no Bot turn and no model.
    const wall = new Date(Date.now() + 5000)
      .toLocaleString('sv-SE', { timeZone: 'Asia/Taipei' })
      .replace(' ', 'T')
    const early = await create(wall, { timeZone: 'Asia/Taipei' })

    check(
      'a local due time is stored as that instant in its zone',
      Math.abs(Date.parse(early.dueAt) - Date.now() - 5000) < 2000,
      early.dueAt,
    )
    check('it is not delivered before it is due', (await saved(early.id)) === 0)
    await until('the reminder to be delivered', async () => delivered(early.id), 70_000)
    check(
      'on time: delivered once into the conversation',
      (await saved(early.id)) === 1 && (await state(early.id)).ackedAt !== undefined,
    )

    // 2. The backend is down at the due time and comes back later.
    const missed = await create(inSeconds(4))

    await stop(backend)
    await wait(6000)
    check('while the backend was down nothing was delivered', (await saved(missed.id)) === 0)
    await startBackend()
    await until('the overdue reminder to be delivered', async () => delivered(missed.id), 70_000)
    check(
      'catch-up: an overdue reminder is delivered after a restart',
      (await saved(missed.id)) === 1,
    )

    // 3. A crash between saving the reminder and acknowledging it.
    const crashed = await create(inSeconds(3600))

    await messages.insertOne({
      sessionId,
      userId,
      messageId: `reminder-${crashed.id}`,
      role: 'user',
      parts: [{ type: 'text', text: 'stand up' }],
      createdAt: new Date(),
    })
    await dueNow(crashed.id, { attempts: 1 })
    await until(
      'the half-delivered reminder to be acknowledged',
      async () => delivered(crashed.id),
      70_000,
    )
    const ackedAt = (await state(crashed.id)).ackedAt

    await wait(SWEEP_WAIT_MS)
    check(
      'crash after save, before ack: one visible reminder, acknowledged once',
      (await saved(crashed.id)) === 1 && (await state(crashed.id)).ackedAt === ackedAt,
    )

    // 4. The conversation can no longer receive it: the owner is told once, by the backend alone.
    const lost = await create(inSeconds(3600))
    const failedBefore = count('agent.reminder.noticed')

    await conversations.updateOne({ sessionId }, { $set: { archivedAt: new Date() } })
    await dueNow(lost.id)
    await until(
      'the reminder to fail',
      async () => (await state(lost.id)).status === 'failed',
      70_000,
    )
    await wait(SWEEP_WAIT_MS)
    const failure = await state(lost.id)

    check(
      'unreachable conversation: failed with a reason',
      Boolean(failure.failureReason),
      failure.failureReason,
    )
    check(
      'the owner is notified exactly once',
      count('agent.reminder.noticed') === failedBefore + 1,
    )
    check('nothing was saved', (await saved(lost.id)) === 0)
    check(
      'the failed reminder stays listed',
      (await call('GET', '/agent/reminders?status=failed')).reminders.some(
        (r: Json) => r.id === lost.id,
      ),
    )

    // 5. Push is not configured here, so the notice the owner finds on opening the conversation is
    // the only one. A failure whose notice was never written (a crash between the two) still gets
    // exactly one.
    await conversations.updateOne({ sessionId }, { $unset: { archivedAt: '' } })
    const exhausted = await create(inSeconds(3600))
    const orphan = await create(inSeconds(3600))
    const notices = (id: string) =>
      messages.countDocuments({ sessionId, messageId: `reminder-failed-${id}` })

    await dueNow(exhausted.id, { attempts: 5 })
    await reminders.updateOne(
      { _id: new ObjectId(orphan.id) },
      { $set: { status: 'failed', failureReason: 'delivery kept failing' } },
    )
    await until(
      'both failures to be noticed',
      async () => (await notices(exhausted.id)) + (await notices(orphan.id)) === 2,
      70_000,
    )
    await wait(SWEEP_WAIT_MS)
    check(
      'a failed reminder leaves exactly one durable notice in the conversation, with push off',
      (await notices(exhausted.id)) === 1 && (await notices(orphan.id)) === 1,
    )
  },
)
