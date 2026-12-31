// What Mexerica knows about a Task that its issue has not been told yet.
import { linkedConversations } from '@/lib/agent/session-resource-lookup'

import { taskResourceKey } from '../linear/task-delivery'

import { taskLinks } from './sync-store'
import { syncText } from './sync-copy'
import { countedPulls, findTrabalho, pullsOf, reportedDone } from './sync-trabalho'
import { attachPull, commentOnce, moveIssue, withIssue } from './sync-write'

import type { Landed } from './sync-landed'
import type { TaskLink } from './sync-store'
import type { Target } from './sync-write'
import type { AgentConversation } from '@/lib/agent/db'
import type { SupportedLanguage } from '@/mexerica/error-copy'
import type { SessionResource } from '@/lib/agent/session-resources'

const DONE_STATES = new Set(['completed', 'canceled', 'duplicate'])

export const isSettled = (task: TaskLink, key: string, issueId: string) =>
  task.facts.some(
    (each) => each.key === key && each.issueId === issueId && each.generation === task.generation,
  )

/** The keys that may still be due, before anything outside Mexerica is asked. */
export function dueKeys(task: TaskLink, row: AgentConversation, issueId: string) {
  const pulls = pullsOf(row)
  const keys = ['started', ...pulls.map((pull) => `pr:${pull.key}`)]

  if (pulls.some((pull) => pull.state === 'merged')) keys.push('partly', 'landed')
  if (pulls.length === 0 && reportedDone(row)) keys.push('finished')

  return keys.filter((key) => !isSettled(task, key, issueId))
}

/** The other Tasks on the same issue, from the ledger and from what conversations carry. */
async function othersOn(task: TaskLink, issueId: string, orgId: string) {
  const known = await taskLinks().find({ teamId: task.teamId, issueId }).toArray()
  const sessions = new Set(known.map((each) => each.sessionId))

  for await (const row of linkedConversations(taskResourceKey(orgId, issueId)))
    if (row.teamId === task.teamId) sessions.add(row.sessionId)
  sessions.delete(task.sessionId)
  const moved = await taskLinks()
    .find({ teamId: task.teamId, sessionId: { $in: [...sessions] }, issueId: { $ne: issueId } })
    .toArray()

  for (const each of moved) sessions.delete(each.sessionId)
  const rows = await Promise.all([...sessions].map((id) => findTrabalho(task.teamId, id)))

  return rows.filter((row) => row !== null)
}

async function allLanded(row: AgentConversation, pulls: SessionResource[], landed: Landed) {
  for (const pull of pulls) if (!(await landed(row, pull))) return false

  return true
}

/** For another Task on an issue where something merged: a closed attempt of its own is over. */
async function finishedWork(row: AgentConversation, landed: Landed) {
  const all = pullsOf(row)
  const pulls = all.filter((pull) => pull.state !== 'closed')

  return pulls.length > 0 ? allLanded(row, pulls, landed) : all.length > 0 || reportedDone(row)
}

async function openSubIssues(target: Target) {
  return withIssue(target, 'edit', ({ issue }) =>
    Promise.resolve(
      issue.children.pageInfo.hasNextPage ||
        issue.children.nodes.some((child) => !DONE_STATES.has(child.state.type)),
    ),
  )
}

/** Whether the work behind the issue has landed, only partly, or nothing can be said yet. */
async function landing(
  target: Target,
  row: AgentConversation,
  orgId: string,
  landed: Landed,
): Promise<'landed' | 'partly' | null> {
  const pulls = countedPulls(pullsOf(row))

  if (!pulls.some((pull) => pull.state === 'merged')) return null
  if (!pulls.every((pull) => pull.state === 'merged')) return 'partly'
  if (await openSubIssues(target)) return 'partly'
  const others = await othersOn(target.task, target.issueId, orgId)

  for (const other of others) if (!(await finishedWork(other, landed))) return 'partly'

  return (await allLanded(row, pulls, landed)) ? 'landed' : null
}

const merged = (row: AgentConversation) =>
  pullsOf(row)
    .filter((pull) => pull.state === 'merged')
    .map((pull) => pull.url)

type Run = {
  target: Target
  row: AgentConversation
  orgId: string
  language: SupportedLanguage
  landed: Landed
}

async function record({ task, issueId }: Target, key: string) {
  const fact = { key, issueId, generation: task.generation, status: 'sent' as const }

  await taskLinks().updateOne({ _id: task._id }, { $push: { facts: { ...fact, at: new Date() } } })
}

/** Sends what is due, one fact at a time; true when something is still being waited for. */
export async function sendFacts({ target, row, orgId, language, landed }: Run): Promise<boolean> {
  const due = new Set(dueKeys(target.task, row, target.issueId))

  if (due.has('started')) {
    await moveIssue(target, 'started')
    await record(target, 'started')
  }
  for (const pull of pullsOf(row)) {
    const key = `pr:${pull.key}`

    if (!due.has(key)) continue
    await attachPull(target, key, pull.url)
    await moveIssue(target, 'review')
    await record(target, key)
  }
  if (due.has('finished')) {
    await commentOnce(target, 'finished', syncText(language, 'finished'))
    await record(target, 'finished')
  }
  if (!due.has('landed')) return false
  const found = await landing(target, row, orgId, landed)

  if (found === 'landed') {
    await moveIssue(target, 'merge')
    await record(target, 'landed')

    return false
  }
  if (found === 'partly' && due.has('partly')) {
    const body = [syncText(language, 'partly'), ...merged(row)].join('\n')

    await commentOnce(target, 'partly', body)
    await record(target, 'partly')
  }

  return true
}
