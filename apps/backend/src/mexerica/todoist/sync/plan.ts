// Decides one round of the sync, with no call to anything: from both sides as they are now and the
// last version equal on both, what goes where. A deletion is never an action here: when one side is
// gone the pair ends, and the other side is left alone.
import { randomUUID } from 'node:crypto'

import { compare, pickFields } from './compare'
import { baseOf, hashOf, readLocal, readRemote, versionOf } from './fields'
import { end, only, repeatable, without } from './pairs'
import { SYNC_FIELDS } from './types'

import type { Read, Values } from './fields'
import type { Round, RoundInput } from './plan-types'
import type { EndedReason, SyncHeld, SyncPair } from './types'
import type { Item } from '../../personal-tasks/model'
import type { TodoistTask } from '../api'

class Planner {
  readonly round: Round = { pairs: [], remote: [], local: [], held: [] }
  private readonly items: Map<string, Item>
  private readonly tasks: Map<string, TodoistTask>
  private readonly usedItems = new Set<string>()
  private readonly usedTasks = new Set<string>()
  private unanswered = false

  constructor(private readonly input: RoundInput) {
    this.items = new Map(input.items.map((item) => [item.id, item]))
    this.tasks = new Map(input.tasks.map((task) => [task.id, task]))
  }

  run(): Round {
    // Every known pair claims its tasks first, so none of them is mistaken for a new one.
    for (const pair of this.input.pairs) {
      this.usedItems.add(pair.localId)
      if (pair.remoteId) this.usedTasks.add(pair.remoteId)
    }
    for (const pair of this.input.pairs) this.known(pair)
    // An unknown task may be our own unanswered creation, so new ones wait for the next round.
    if (!this.unanswered) this.fresh()

    return this.round
  }

  private keep(pair: SyncPair) {
    this.round.pairs.push(pair)

    return pair
  }

  private drop(pair: SyncPair, reason: EndedReason) {
    this.keep(end(pair, reason))
  }

  private hold(side: SyncHeld['side'], title: string, read: Read) {
    if (!read.ok) this.round.held.push({ side, title: title.slice(0, 300), reason: read.reason })
  }

  private known(pair: SyncPair) {
    if (pair.state === 'creating_todoist') return this.creatingRemote(pair)
    if (pair.state === 'creating_mexerica') return this.creatingLocal(pair)
    const item = this.items.get(pair.localId)
    const task = pair.remoteId ? this.tasks.get(pair.remoteId) : undefined
    const here = item?.listId === this.input.listId

    if (pair.state === 'ended') {
      // Back on both sides: it goes on from the last equal version. Gone from both: forgotten.
      if (item && here && task) this.linked(without({ ...pair, state: 'linked' }, 'ended'), item)
      else if (item || task) this.keep(pair)

      return
    }
    if (!item) return this.drop(pair, 'mexerica_deleted')
    if (!here) return this.drop(pair, 'mexerica_moved')
    this.linked(pair, item)
  }

  private linked(pair: SyncPair, item: Item) {
    const remoteId = pair.remoteId ?? ''
    const open = this.tasks.get(remoteId)
    const absent = open ? undefined : this.input.absent.get(remoteId)

    if (absent?.kind === 'deleted') return this.drop(pair, 'todoist_deleted')
    if (absent?.kind === 'moved') return this.drop(pair, 'todoist_moved')
    const doneHere = item.completedAt !== null
    const local = readLocal(item)

    if (!open && pair.done) {
      if (!doneHere) this.round.remote.push({ kind: 'reopen', pair: this.keep(pair) })
      else this.keep(pair)

      return
    }
    const task = open ?? (absent?.kind === 'completed' ? absent.task : undefined)

    // Not looked up: nothing is known about it, so nothing is done about it.
    if (!task) {
      this.keep(pair)

      return
    }
    const remote = readRemote(task, this.input.zone)

    if (!local.ok || !remote.ok) {
      this.hold('mexerica', item.title, local)
      if (local.ok) this.hold('todoist', task.content, remote)
      this.keep(pair)

      return
    }
    this.merge(pair, item, { local: local.values, remote: remote.values, open: open !== undefined })
  }

  private merge(
    pair: SyncPair,
    item: Item,
    { local, remote, open }: { local: Values; remote: Values; open: boolean },
  ) {
    const { pull, push, conflicts, base } = compare(pair, local, remote)
    const doneHere = item.completedAt !== null
    const doneThere = !open
    const next = this.keep({
      ...without(pair, 'conflicts'),
      base,
      ...(doneHere === doneThere ? { done: doneHere } : {}),
      ...(conflicts.length > 0 ? { conflicts } : {}),
    })

    if (next.refused && next.refused !== versionOf(local)) delete next.refused
    if (pull.length > 0) {
      const values = pickFields(local, remote, pull)

      this.round.local.push({ kind: 'update', pair: next, values, fields: pull })
    }
    // A completed task takes no edit in Todoist: the change waits until it is reopened.
    if (push.length > 0 && open) {
      if (next.refused)
        this.round.held.push({ side: 'mexerica', title: local.title, reason: 'refused' })
      else this.round.remote.push({ kind: 'update', pair: next, values: local, fields: push })
    }
    if (doneHere === doneThere) return
    // Only the side that differs from the last equal state moved, so the other one follows it.
    if (doneHere !== pair.done) {
      this.round.remote.push(
        doneHere
          ? { kind: 'complete', pair: next, at: item.completedAt ?? '' }
          : { kind: 'reopen', pair: next },
      )
    } else this.round.local.push({ kind: doneThere ? 'complete' : 'reopen', pair: next })
  }

  private creatingLocal(pair: SyncPair) {
    const item = this.items.get(pair.localId)
    const task = this.tasks.get(pair.remoteId ?? '')

    // Created, and the answer was lost.
    if (item) return this.linked({ ...pair, state: 'linked' }, item)
    // Gone from Todoist before it was ever copied: there is nothing to pair.
    if (!task) return
    const remote = readRemote(task, this.input.zone)

    if (!remote.ok) return this.hold('todoist', task.content, remote)
    this.round.local.push({
      kind: 'create',
      pair: this.keep({ ...pair, base: baseOf(remote.values) }),
      values: remote.values,
    })
  }

  /** A task nobody claims that is exactly what this pair asked Todoist to create. */
  private createdFor(pair: SyncPair) {
    return this.input.tasks.find((task) => {
      if (this.usedTasks.has(task.id)) return false
      const read = readRemote(task, this.input.zone)

      return (
        read.ok && SYNC_FIELDS.every((field) => hashOf(read.values, field) === pair.base[field])
      )
    })
  }

  private creatingRemote(pair: SyncPair) {
    const item = this.items.get(pair.localId)
    // Todoist may have created it and the answer was lost: then it is already there.
    const task = this.createdFor(pair)

    if (task) {
      this.usedTasks.add(task.id)
      const found: SyncPair = {
        ...without(pair, 'create', 'refused'),
        state: 'linked',
        remoteId: task.id,
      }

      if (!item) this.keep(end(found, 'mexerica_deleted'))
      else if (item.listId !== this.input.listId) this.keep(end(found, 'mexerica_moved'))
      else this.linked(found, item)

      return
    }
    const wanted = item?.listId === this.input.listId && item.completedAt === null
    const local = item && readLocal(item)

    if (!wanted || !repeatable(pair, this.input.now) || !local?.ok) {
      // The person changed their mind, or too long passed: from here on it is a task like any other.
      if (item) this.usedItems.delete(item.id)

      return
    }
    if (pair.refused === versionOf(local.values)) {
      this.round.held.push({ side: 'mexerica', title: item.title, reason: 'refused' })
      this.keep(pair)

      return
    }
    if (!pair.refused) this.unanswered = true
    this.round.remote.push({
      kind: 'create',
      pair: this.keep(without(pair, 'refused')),
      values: local.values,
    })
  }

  /** Tasks with no pair: joined when both sides have the same title, copied otherwise. */
  private fresh() {
    const items = this.input.items.flatMap((item) => {
      if (
        this.usedItems.has(item.id) ||
        item.listId !== this.input.listId ||
        item.completedAt ||
        item.archivedAt
      )
        return []
      const read = readLocal(item)

      this.hold('mexerica', item.title, read)

      return read.ok ? [{ item, values: read.values }] : []
    })
    const tasks = this.input.tasks.flatMap((task) => {
      if (this.usedTasks.has(task.id)) return []
      const read = readRemote(task, this.input.zone)

      this.hold('todoist', task.content, read)

      return read.ok ? [{ task, values: read.values }] : []
    })
    const joined = new Set<unknown>()

    for (const mine of items) {
      const theirs = only(tasks, mine.values.title)

      if (!theirs || only(items, mine.values.title) !== mine) continue
      joined.add(mine).add(theirs)
      this.merge(
        {
          id: randomUUID(),
          state: 'linked',
          localId: mine.item.id,
          remoteId: theirs.task.id,
          base: {},
          done: false,
        },
        mine.item,
        { local: mine.values, remote: theirs.values, open: true },
      )
    }
    for (const mine of items) {
      if (joined.has(mine)) continue
      this.round.remote.push({
        kind: 'create',
        values: mine.values,
        pair: this.keep({
          id: randomUUID(),
          state: 'creating_todoist',
          localId: mine.item.id,
          remoteId: null,
          base: baseOf(mine.values),
          done: false,
          create: { uuid: randomUUID(), tempId: randomUUID(), at: new Date(this.input.now) },
        }),
      })
    }
    for (const theirs of tasks) {
      if (joined.has(theirs)) continue
      this.round.local.push({
        kind: 'create',
        values: theirs.values,
        pair: this.keep({
          id: randomUUID(),
          state: 'creating_mexerica',
          localId: randomUUID(),
          remoteId: theirs.task.id,
          base: baseOf(theirs.values),
          done: false,
        }),
      })
    }
  }
}

export const planRound = (input: RoundInput): Round => new Planner(input).run()
