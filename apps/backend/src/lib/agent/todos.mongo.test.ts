// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A Task's to-do list against a real MongoDB: the open filter and the per-Task scope of done are
// query semantics a fake collection would only echo. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { withPageContext } from '@/lib/claude-code-preview/preview-prompt'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { observeTodoAdoption } from '@/mexerica/todo-policy/adoption'
import { filterAutomaticFollowups } from '@/mexerica/todo-policy/continuation'

import { agentConversations } from './db/shared'
import { resolveEntityRefs } from './entity-refs'
import { systemSender } from './message-metadata'
import { SCHEDULED_WORK_SENDER } from './message-system-sender'
import { reminders, setupReminderIndexes } from './reminders'
import {
  createTodoTools,
  openTodos,
  setupTodoIndexes,
  todoNeedsLogin,
  todos,
  turnPending,
} from './todos'

const owner = new ObjectId()
const team = new ObjectId()
const teamId = team.toHexString()
const taskId = `todo-test-${teamId}`
const otherTask = `${taskId}-other`

type Run = (input: Record<string, unknown>) => Promise<Record<string, unknown>>
const tools = (task: string) =>
  createTodoTools(owner.toHexString(), task, teamId) as unknown as { todos: { execute: Run } }
const run = (task: string, input: Record<string, unknown>) =>
  tools(task).todos.execute({ label: 'x', ...input })

/** Seeds `count` open notes a minute apart, oldest first, and returns their Pending lines. */
const seed = async (count: number) => {
  await todos().deleteMany({ taskId })
  const base = Date.now() - count * 60_000
  const notes = Array.from({ length: count }, (_, i) => ({
    _id: new ObjectId(),
    userId: owner.toHexString(),
    teamId,
    taskId,
    title: `note ${String(i)}`,
    createdAt: new Date(base + i * 60_000),
  }))

  await todos().insertMany(notes)

  return notes.map((note) => `- ${note._id.toHexString()} (<1h): ${note.title}`)
}

// db().collection() builds a new Collection per call, so the failure is injected on the class,
// and only for the named collection; every other call runs the real driver.
const failOn = (method: 'insertOne' | 'updateOne', collection: string) => {
  const original = Reflect.get(Collection.prototype, method) as (
    ...args: unknown[]
  ) => Promise<unknown>

  return spyOn(Collection.prototype, method).mockImplementation(function (
    this: Collection,
    ...args: unknown[]
  ) {
    if (this.collectionName === collection) return Promise.reject(new Error(`${method} failed`))

    return original.apply(this, args) as never
  } as never)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a Task to-do list', () => {
  beforeAll(async () => {
    await connectDb()
    await setupTodoIndexes()
    await setupReminderIndexes()
    await teams().insertOne({
      _id: team,
      name: 'todo-test',
      avatarUrl: '',
      ownerID: owner,
      contactEmails: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      members: [{ userId: owner, role: 'ADMIN', joinedAt: new Date() }],
    } as never)
    await agentConversations().insertMany(
      [taskId, otherTask].map((sessionId) => ({
        sessionId,
        teamId,
        userId: owner.toHexString(),
        title: 'todo-test',
        firstMessage: 'hi',
        messageCount: 0,
        createdAt: new Date(),
        lastActiveAt: new Date(),
      })),
    )
  })

  afterAll(async () => {
    await todos().deleteMany({ taskId: { $in: [taskId, otherTask] } })
    await reminders().deleteMany({ userId: owner.toHexString() })
    await agentConversations().deleteMany({ sessionId: { $in: [taskId, otherTask] } })
    await teams().deleteOne({ _id: team })
    await closeDb()
  })

  test('lists what is open, oldest first, and drops what is done', async () => {
    const first = await run(taskId, { action: 'add', title: 'first' })
    const second = await run(taskId, { action: 'add', title: 'second' })

    await run(taskId, { action: 'done', id: first.id })

    expect((await openTodos(teamId, taskId)).map((todo) => todo.title)).toEqual(['second'])
    // Each note names itself, so a post can show it live (#6602).
    const named = (id: unknown) => ({
      id,
      ref: { kind: 'todo', id },
      uri: `mexerica://todo/${String(id)}`,
    })

    expect(second).toEqual(named(second.id))
    expect(await run(taskId, { action: 'list' })).toMatchObject({
      todos: [{ title: 'second', ...named(second.id) }],
    })
  })

  test('each note gets an alarm in its own Task, at its dueAt, and crossing it off cancels it', async () => {
    const dueAt = new Date(Date.now() + 3_600_000)
    const { id } = await run(taskId, {
      action: 'add',
      title: 'chase the review',
      dueAt: dueAt.toISOString(),
    })
    const alarm = await reminders().findOne({ dedupeKey: `todo-${String(id)}` })

    expect(alarm).toMatchObject({
      sessionId: taskId,
      kind: 'alarm',
      createdBy: 'conversation',
      status: 'pending',
      dueAt,
    })
    expect(alarm?.text).toContain(`${String(id)}: chase the review`)
    await run(taskId, { action: 'done', id })
    expect((await reminders().findOne({ _id: alarm?._id }))?.status).toBe('cancelled')
  })

  test('a note given no time still gets an alarm, a day later', async () => {
    const { id } = await run(taskId, { action: 'add', title: 'someday' })
    const alarm = await reminders().findOne({ dedupeKey: `todo-${String(id)}` })
    const inHours = ((alarm?.dueAt.getTime() ?? 0) - Date.now()) / 3_600_000

    expect(inHours).toBeGreaterThan(23.9)
    expect(inHours).toBeLessThanOrEqual(24)
    await run(taskId, { action: 'done', id })
  })

  test('a note whose alarm cannot be set is not written', async () => {
    const before = await todos().countDocuments({ taskId })
    const past = new Date(Date.now() - 60_000).toISOString()

    await expect(run(taskId, { action: 'add', title: 'late', dueAt: past })).rejects.toThrow(
      'dueAt must be in the future',
    )
    expect(await todos().countDocuments({ taskId })).toBe(before)
  })

  test('a note that cannot be written leaves no live alarm behind', async () => {
    const title = 'insert fails'
    const insert = failOn('insertOne', 'agent_todos')

    try {
      await expect(run(taskId, { action: 'add', title })).rejects.toThrow('insertOne failed')
    } finally {
      insert.mockRestore()
    }
    expect(await todos().countDocuments({ taskId, title })).toBe(0)
    const alarm = await reminders().findOne({ sessionId: taskId, text: { $regex: title } })

    expect(alarm?.status).toBe('cancelled')
  })

  test('a failed cleanup does not hide why the note was not written', async () => {
    const title = 'insert and cleanup fail'
    const insert = failOn('insertOne', 'agent_todos')
    const update = failOn('updateOne', 'agent_reminders')

    try {
      await expect(run(taskId, { action: 'add', title })).rejects.toThrow('insertOne failed')
    } finally {
      insert.mockRestore()
      update.mockRestore()
    }
    expect(await todos().countDocuments({ taskId, title })).toBe(0)
  })

  test("another Task cannot close this one's to-do, and done does not repeat", async () => {
    const { id } = await run(taskId, { action: 'add', title: 'mine' })

    await expect(run(otherTask, { action: 'done', id })).rejects.toThrow('No open to-do')
    await run(taskId, { action: 'done', id })
    await expect(run(taskId, { action: 'done', id })).rejects.toThrow('No open to-do')
  })

  test('a to-do is reached only through its own team', async () => {
    const { id } = await run(taskId, { action: 'add', title: 'scoped' })

    expect(await openTodos(new ObjectId().toHexString(), taskId)).toEqual([])
    await run(taskId, { action: 'done', id })
  })

  test('marks, clears and completes an old note without changing the legacy entity status or its alarm', async () => {
    const { id } = await run(otherTask, { action: 'add', title: 'Leia o relatório' })
    const userId = owner.toHexString()
    const note = { kind: 'todo' as const, id: String(id) }
    const readRef = () => resolveEntityRefs([note], { userId, teamId })
    const update = (status: string) => run(otherTask, { action: 'update', id, status })

    expect(await run(otherTask, { action: 'list' })).toMatchObject({
      todos: [{ status: 'pending' }],
    })
    expect(await readRef()).toMatchObject([{ status: 'open', todoStatus: 'pending' }])
    await expect(run(taskId, { action: 'update', id, status: 'in_progress' })).rejects.toThrow(
      'No open to-do',
    )
    expect(await update('requires_user_auth')).toMatchObject({
      updated: { id, status: 'requires_user_auth' },
    })
    expect(await turnPending(teamId, otherTask)).toContain('[needs the user to sign in]')
    expect(await readRef()).toMatchObject([{ status: 'open', todoStatus: 'requires_user_auth' }])
    expect(await todoNeedsLogin(teamId, otherTask, userId)).toBeTrue()
    expect(await todoNeedsLogin(teamId, taskId, userId)).toBeFalse()
    expect(await update('in_progress')).toMatchObject({ updated: { id, status: 'in_progress' } })
    expect(await todoNeedsLogin(teamId, otherTask, userId)).toBeFalse()
    await update('requires_user_auth')
    await run(otherTask, { action: 'done', id })
    expect(await readRef()).toMatchObject([{ status: 'done', todoStatus: 'done' }])
    expect(await todoNeedsLogin(teamId, otherTask, userId)).toBeFalse()
    expect((await reminders().findOne({ dedupeKey: `todo-${String(id)}` }))?.status).toBe(
      'cancelled',
    )
  })

  test('stops todo alarms on login or two empty resumptions without taking away a human turn', async () => {
    const userId = owner.toHexString()
    const scope = { userId, teamId, sessionId: otherTask }
    const { id } = await run(otherTask, { action: 'add', title: 'Confirme as permissões' })
    const alarm = await reminders().findOne({ ...scope, dedupeKey: `todo-${String(id)}` })
    const scheduled = `${SCHEDULED_WORK_SENDER}${alarm?._id.toHexString()}`
    const auto = { role: 'user' as const, parts: [], metadata: systemSender(scheduled, 'Example') }
    const human = { role: 'user' as const, parts: [], metadata: undefined }
    const reply = { role: 'assistant' as const, parts: [{ type: 'text', text: 'Nada mudou.' }] }

    expect(await filterAutomaticFollowups(scope, [auto, reply], [auto])).toEqual([auto])
    expect(
      await filterAutomaticFollowups(scope, [auto, reply, auto, reply], [auto, human]),
    ).toEqual([human])
    await run(otherTask, { action: 'update', id, status: 'requires_user_auth' })
    expect(await filterAutomaticFollowups(scope, [], [auto, human])).toEqual([human])
    await run(otherTask, { action: 'done', id })
    expect(await filterAutomaticFollowups(scope, [], [auto])).toEqual([auto])
  })

  test('claims one checklist reminder, skips when a todo is open, and resets after a new list', async () => {
    const scope = { userId: owner.toHexString(), teamId, sessionId: otherTask }
    const notices: unknown[] = []
    const turn = () => {
      const { observe, flush } = observeTodoAdoption(scope, (frame) => notices.push(frame))

      for (const toolCallId of ['1', '2', '3']) {
        observe({
          kind: 'tool',
          title: 'Read',
          toolCallId,
          status: 'completed',
          acpCall: { started: false },
        })
      }

      return flush()
    }

    await Promise.all([turn(), turn()])
    expect(notices).toHaveLength(1)
    await turn()
    expect(notices).toHaveLength(1)
    await agentConversations().updateOne(scope, {
      $set: { todoAdoptionRemindedAt: new Date(Date.now() - 60_000) },
    })
    const { id } = await run(otherTask, { action: 'add', title: 'Check the report' })

    await turn()
    expect(notices).toHaveLength(1)
    await run(otherTask, { action: 'done', id })
    await turn()
    expect(notices).toHaveLength(2)
  })

  test('the turn names open to-dos in its page context, and drops the line when none are', async () => {
    await todos().deleteMany({ taskId })
    expect(await turnPending(teamId, taskId)).toBeNull()
    expect(await withPageContext(undefined, { teamId, sessionId: taskId })).toBeUndefined()

    const { id } = await run(taskId, { action: 'add', title: 'waiting' })

    const block = `Pending: todos 1 (oldest <1h).\n- ${String(id)} (<1h): waiting`

    expect(await turnPending(teamId, taskId)).toBe(block)
    expect(await withPageContext('ctx', { teamId, sessionId: taskId })).toBe(`ctx\n\n${block}`)
    await run(taskId, { action: 'done', id })
  })

  test('the turn spells out the oldest 10 notes, and counts the rest', async () => {
    const lines = await seed(11)

    expect(await turnPending(teamId, taskId)).toBe(
      [
        'Pending: todos 11 (oldest <1h).',
        ...lines.slice(0, 10),
        '… and 1 more in todos list.',
      ].join('\n'),
    )
  })

  test('exactly 10 open notes are all listed, with nothing more to count', async () => {
    const lines = await seed(10)

    expect(await turnPending(teamId, taskId)).toBe(
      ['Pending: todos 10 (oldest <1h).', ...lines].join('\n'),
    )
    await todos().deleteMany({ taskId })
  })
})
