/* eslint-disable @typescript-eslint/no-unsafe-assignment -- route answers are read loosely */
// The automatic updates against a real database and the fake Linear.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { teams, users } from '@/lib/identity/shared'
import { linearKeys } from '../linear/store'
import { PROJECT_ISSUE_TASKS_TEAM_DATA } from '../team-data/project-issues-data'

import { ana, bia, issueHarness, team } from './project-issues.harness.fixture'
import { issueConsents, removeProjectSync, taskLinks } from './sync-store'
import { pull, syncHarness } from './sync.harness.fixture'

const h = issueHarness()
const s = syncHarness(h)

const count = (name: string) => s.writes().filter((each) => each === name).length
const comments = () => [...h.linear().comments.values()]

/** A project linked to the red team with one Task of Ana's. */
async function started(over: Record<string, unknown> = {}) {
  const linked = await h.linked({ kind: 'team', id: h.linear().red })
  const sessionId = await s.addTask(linked.project._id, ana, over)

  return { ...linked, sessionId, red: h.linear().red }
}

/** A Task that carries an issue already in Linear. */
const carrying = (issueId: string, ...more: ReturnType<typeof pull>[]) => ({
  linkedResources: [
    {
      id: 'linear',
      key: `linear/${h.linear().org}/${issueId}`,
      provider: 'linear',
      integrationId: h.linear().org,
      resourceId: issueId,
      title: 'X-1',
      url: 'https://linear.app/sample/issue/X-1',
      state: 'unstarted',
      linkedAt: new Date().toISOString(),
    },
    ...more,
  ],
})

describe('facts', () => {
  test('a new Task gets one issue with its title only, started and assigned', async () => {
    const { sessionId } = await started()

    await s.sweep()
    const issue = s.made()!

    expect(issue).toMatchObject({ stateId: 'st-doing', title: 'Fix the checkout' })
    expect(issue.assigneeId).toStartWith('user-')
    expect((await s.ledger(sessionId))!.issueId).toBe(issue.id)
    const before = s.writes()

    await s.tick()
    await s.tick()
    expect(s.writes()).toEqual(before)
    expect(JSON.stringify(h.linear().calls.map((call) => call.variables))).not.toContain(
      'private words',
    )
  })

  test('two reconcilers at once and a lost ledger never make a second issue', async () => {
    const { sessionId } = await started({ linkedResources: [pull(1, 'open')] })

    await Promise.all([s.sweep(), s.sweep(), s.sweep()])
    expect(count('ProjectIssuesCreate')).toBe(1)
    expect(count('ProjectIssuesAttach')).toBe(1)
    expect(s.made()!.stateId).toBe('st-review')
    await taskLinks().deleteMany({ sessionId })
    await s.tick()
    expect(count('ProjectIssuesCreate')).toBe(1)
    expect(h.linear().attachments.size).toBe(1)
  })

  test('partly merged comments once and stays open; all landed moves to done', async () => {
    const { sessionId } = await started({
      linkedResources: [pull(1, 'merged'), pull(2, 'open')],
    })

    s.landed.add('github/1/2/1')
    await s.sweep()
    await s.tick()
    expect(s.made()!.stateId).toBe('st-review')
    expect(comments()).toHaveLength(1)
    expect(comments()[0]!.body).toBe(
      'Part of the work was merged. This issue stays open.\nhttps://github.com/acme/shop/pull/1',
    )
    await s.change(sessionId, { linkedResources: [pull(1, 'merged'), pull(2, 'merged')] })
    s.landed.add('github/1/2/2')
    await s.tick()
    expect(s.made()!.stateId).toBe('st-done')
    await s.tick()
    expect(comments()).toHaveLength(1)
  })

  test('a merge that is not into the default branch does not close it', async () => {
    await started({ linkedResources: [pull(1, 'merged')] })

    await s.sweep()
    await s.tick()
    expect(s.made()!.stateId).toBe('st-review')
    expect(comments()).toHaveLength(0)
  })

  test('another unfinished Task on the issue keeps it open', async () => {
    const issue = h.linear().issues[1]
    const { project } = await started(carrying(issue.id, pull(1, 'merged')))

    s.landed.add('github/1/2/1')
    await s.addTask(project._id, ana, carrying(issue.id, pull(2, 'open')))
    await s.sweep()
    await s.tick()
    expect(issue.stateId).not.toBe('st-done')
    expect(comments()).toHaveLength(1)
  })

  test('an open sub-issue keeps it open', async () => {
    const issue = h.linear().issues[1]

    h.linear().issues.push({
      id: crypto.randomUUID(),
      teamId: h.linear().red,
      projectId: null,
      title: 'child',
      parentId: issue.id,
    })
    s.landed.add('github/1/2/1')
    await started(carrying(issue.id, pull(1, 'merged')))
    await s.sweep()
    expect(issue.stateId).not.toBe('st-done')
  })

  test('done without a pull request comments once and stays open', async () => {
    await started({ taskReport: { id: 'r', status: 'done', summary: 'secret', at: new Date() } })

    await s.sweep()
    await s.tick()
    expect(comments().map((each) => each.body)).toEqual([
      'The task finished without a pull request. This issue stays open.',
    ])
    expect(s.made()!.stateId).toBe('st-doing')
  })

  test('a finished issue is never moved, and a move made by hand is not fought', async () => {
    const [, finished] = h.linear().issues
    const { sessionId } = await started()

    finished.stateId = 'st-canceled'
    await s.sweep()
    s.made()!.stateId = 'st-backlog'
    await s.change(sessionId, { linkedResources: [pull(1, 'open')] })
    await s.tick()
    expect(s.made()!.stateId).toBe('st-backlog')
    expect(count('ProjectIssuesAttach')).toBe(1)
    await s.addTask((await s.ledger(sessionId))!.projectId, ana, carrying(finished.id))
    await s.tick()
    expect(finished.stateId).toBe('st-canceled')
    expect(finished.assigneeId).toBeUndefined()
  })
})

describe('nothing is written', () => {
  test('with updates off', async () => {
    const { base } = await started()

    await h.as({ userId: ana })('PATCH', `${base}/link`, {
      sync: { enabled: false, createIssue: true },
      expectedRevision: 1,
    })
    await s.sweep()
    expect(s.writes()).toEqual([])
  })

  test('with creation off, though a linked issue is still updated', async () => {
    const issue = h.linear().issues[1]
    const { base, project } = await started()

    await h.as({ userId: ana })('PATCH', `${base}/link`, {
      sync: { enabled: true, createIssue: false },
      expectedRevision: 1,
    })
    await s.addTask(project._id, ana, carrying(issue.id))
    await s.sweep()
    expect(count('ProjectIssuesCreate')).toBe(0)
    expect(issue.stateId).toBe('st-doing')
  })

  test('without the consent of the owner, while the Task goes on', async () => {
    const { base, put, project } = await started()
    const hers = await s.addTask(project._id, bia)

    await h.addKey(bia, [h.linear().red])
    expect((await h.as({ userId: bia })('GET', `${base}/link`)).body.consent).toBe('unset')
    const refuse = await h.as({ userId: ana })('PUT', `${base}/consent`, {
      allowed: false,
      generation: put.link.generation,
    })

    expect(refuse.body).toEqual({ consent: 'no' })
    await s.sweep()
    expect(s.writes()).toEqual([])
    expect(await s.ledger(hers)).toBeNull()
    const stale = await h.as({ userId: bia })('PUT', `${base}/consent`, {
      allowed: true,
      generation: crypto.randomUUID(),
    })

    expect(stale.status).toBe(409)
  })

  test('for Tasks started while creation was off, once it is switched on again', async () => {
    const { base, project } = await h.linked({ kind: 'team', id: h.linear().red })
    const call = h.as({ userId: ana })
    const patch = (createIssue: boolean, expectedRevision: number) =>
      call('PATCH', `${base}/link`, { sync: { enabled: true, createIssue }, expectedRevision })

    await patch(false, 1)
    await s.addTask(project._id, ana, { createdAt: new Date() })
    await Bun.sleep(5)
    await patch(true, 2)
    await s.sweep()
    expect(s.writes()).toEqual([])
  })

  test('for Tasks started before the consent', async () => {
    await started({ createdAt: new Date('2026-01-01T00:00:00Z') })

    await s.sweep()
    expect(s.writes()).toEqual([])
  })

  test('for a member whose consent was for the target before', async () => {
    const { base, key, put, project } = await h.linked({ kind: 'team', id: h.linear().red })
    const call = h.as({ userId: bia })

    await h.addKey(bia, [h.linear().red, h.linear().blue])
    await call('PUT', `${base}/consent`, { allowed: true, generation: put.link.generation })
    await s.addTask(project._id, bia)
    await h.as({ userId: ana })('PUT', `${base}/link`, {
      accountId: key.id,
      scope: { kind: 'team', id: h.linear().blue },
      expectedRevision: 1,
    })
    await s.sweep()
    expect(s.writes()).toEqual([])
    expect((await call('GET', `${base}/link`)).body.consent).toBe('unset')
  })

  test('on an issue moved out of the link', async () => {
    const issue = h.linear().issues[1]
    const { sessionId } = await started(carrying(issue.id))

    issue.teamId = h.linear().blue
    await s.sweep()
    expect(s.writes()).toEqual([])
    expect((await s.ledger(sessionId))!.facts.map((fact) => fact.status)).toEqual(['closed'])
    issue.teamId = h.linear().red
    await s.tick()
    expect(s.writes()).toEqual([])
  })

  test('for an owner removed from the team', async () => {
    await started()
    await teams().updateOne({ _id: new ObjectId(team) }, {
      $pull: { members: { userId: new ObjectId(ana) } },
    } as never)
    await s.sweep()
    expect(s.writes()).toEqual([])
  })

  test('with a Bot whose grant lacks the verb', async () => {
    const botId = crypto.randomUUID()
    const { sessionId, key } = await started({ parentSessionId: botId })
    const { grantsForAccount } = await import('../linear/connections')
    const { setAccountBot } = await import('../linear/grants')
    const owner = { teamId: team, userId: ana, membership: 0, teamRole: 'EDITOR' as const }

    await agentConversations().insertOne({
      sessionId: botId,
      userId: ana,
      teamId: team,
      avatar: '05-bot',
      title: 'Bot',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
    await setAccountBot(owner, key.id, botId, ['read'])
    expect((await grantsForAccount(owner, key.id)).bots).toHaveLength(1)
    await s.sweep()
    expect(s.writes()).toEqual([])
    expect((await s.ledger(sessionId))!.lastError).toBe('linear_bot_not_allowed')
  })

  test('when the own account needs reconnecting, though a team workspace could write', async () => {
    const { sessionId, key } = await started()

    await h.addTeamWorkspace([h.linear().red])
    await linearKeys().updateOne({ _id: key._id }, { $set: { status: 'reconnect' } })
    await s.sweep()
    expect(s.writes()).toEqual([])
    expect((await s.ledger(sessionId))!.lastError).toBe('linear_reconnect')
  })
})

describe('failures', () => {
  test('Linear down, then back; given up after seven days until retried', async () => {
    const { sessionId, base } = await started()
    const call = h.as({ userId: ana })

    h.linear().faults.down = true
    await s.sweep()
    let row = (await s.ledger(sessionId))!

    expect(row.attempts).toBe(1)
    let listed = (await call('GET', `${base}/tasks`)).body.tasks[0]

    expect(listed).toMatchObject({ sync: 'pending', issueId: null })
    await s.tick(8 * 24 * 60 * 60_000)
    listed = (await call('GET', `${base}/tasks`)).body.tasks[0]
    expect(listed.sync).toBe('failed')
    h.linear().faults.down = false
    await s.tick()
    expect(s.writes()).toEqual([])
    await call('POST', `${base}/tasks/${sessionId}/retry`)
    await s.tick()
    row = (await s.ledger(sessionId))!
    expect(row).toMatchObject({ attempts: 0, gaveUp: false })
    expect(s.made()!.stateId).toBe('st-doing')
  })

  test('an answer that got lost does not make a second comment', async () => {
    const issue = h.linear().issues[1]

    issue.stateId = 'st-review'
    issue.assigneeId = 'someone'
    await started({
      ...carrying(issue.id),
      taskReport: { id: 'r', status: 'done', summary: '', at: new Date() },
    })
    h.linear().faults.dropAnswerOnce = true
    await s.sweep()
    await s.tick()
    expect(comments()).toHaveLength(1)
    expect(count('ProjectIssuesCommentCreate')).toBe(1)
  })

  test('a link to all teams leaves the choice to the owner', async () => {
    const { project, base } = await h.linked({ kind: 'all' })
    const sessionId = await s.addTask(project._id, ana)

    await s.sweep()
    expect(s.writes()).toEqual([])
    const listed = (await h.as({ userId: ana })('GET', `${base}/tasks`)).body.tasks

    expect(listed).toEqual([expect.objectContaining({ sessionId, sync: 'choose' })])
  })
})

describe('routes', () => {
  test('lists with issue ids only for who reads them, and the owner chooses', async () => {
    const [, issue] = h.linear().issues
    const { base, sessionId } = await started()
    const call = h.as({ userId: ana })
    const other = h.as({ userId: bia })
    const chosen = await call('PUT', `${base}/tasks/${sessionId}`, { issueId: issue.id })

    expect(chosen.body.task).toMatchObject({ sessionId, issueId: issue.id, sync: 'ok' })
    expect((await other('GET', `${base}/tasks`)).body.tasks[0].issueId).toBeNull()
    expect((await other('PUT', `${base}/tasks/${sessionId}`, { issueId: null })).status).toBe(403)
    const filtered = await call('GET', `${base}/tasks?issueId=${crypto.randomUUID()}`)

    expect(filtered.body.tasks).toEqual([])
    const hidden = await call('PUT', `${base}/tasks/${sessionId}`, {
      issueId: h.linear().issues[2].id,
    })

    expect(hidden.status).toBe(404)
    await call('PUT', `${base}/tasks/${sessionId}`, { issueId: null })
    await s.sweep()
    expect(s.writes()).toEqual([])
  })

  test('starting on an issue returns the open Task the person has on it', async () => {
    const issue = h.linear().issues[1]
    const { base, sessionId } = await started(carrying(issue.id))
    const answer = await h.as({ userId: ana })('POST', `${base}/${issue.id}/start`, {
      botId: 'bot',
      request: 'Do it',
    })

    expect(answer).toEqual({ status: 200, body: { sessionId, existing: true } })
    const unknown = await h.as({ userId: ana })('POST', `${base}/${issue.id}/start`, {
      botId: 'bot',
      request: 'Do it',
      another: true,
    })

    expect(unknown.body.error.code).toBe('linear_task_destination_unavailable')
  })

  test('starting on an issue opens a private Task with the Bot, already linked', async () => {
    const issue = h.linear().issues[1]
    const { base, project } = await h.linked({ kind: 'team', id: h.linear().red })
    const botId = crypto.randomUUID()
    const saved = config.claudeCodePreview.developmentRuntimeEndpoint
    const migrate = config.migrateResourceLinks

    config.migrateResourceLinks = false
    config.claudeCodePreview.developmentRuntimeEndpoint = {
      url: 'wss://runtime.example.invalid/acp',
      authKey: 'synthetic',
    }
    await users().deleteMany({ _id: new ObjectId(ana) })
    await users().insertOne({
      _id: new ObjectId(ana),
      name: 'Test member',
      username: `fixture-${ana}`,
      email: `fixture-${ana}@example.invalid`,
      avatarURL: '',
      language: 'pt-BR',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await agentConversations().insertOne({
      sessionId: botId,
      userId: ana,
      teamId: team,
      avatar: '05-bot',
      title: 'Bot',
      generalAccess: 'none',
      agentRuntime: 'claude-code',
      runtimeId: 'development-claude-code',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
    const start = () =>
      h.as({ userId: ana })('POST', `${base}/${issue.id}/start`, { botId, request: 'Do it' })
    const first = await start()

    expect(first.status).toBe(201)
    const again = await start()

    expect(again.body.sessionId).toBe(first.body.sessionId)
    expect(
      await agentConversations().findOne({ sessionId: first.body.sessionId as string }),
    ).toMatchObject({ mexericaProjectId: project._id, generalAccess: 'none' })
    await s.sweep()
    expect(count('ProjectIssuesCreate')).toBe(0)
    expect(issue.stateId).toBe('st-doing')
    // The comments, if any, are in the owner's language.
    await s.change(first.body.sessionId as string, {
      taskReport: { id: 'r', status: 'done', summary: '', at: new Date() },
    })
    await s.tick()
    expect(comments().map((each) => each.body)).toEqual([
      'O trabalho terminou sem pull request. Esta issue continua aberta.',
    ])
    config.claudeCodePreview.developmentRuntimeEndpoint = saved
    config.migrateResourceLinks = migrate
  })

  test('a change a person makes in Linear causes no write', async () => {
    await started()
    await s.sweep()
    const before = s.writes()

    Object.assign(s.made()!, { stateId: 'st-todo', assigneeId: 'someone-else', title: 'Renamed' })
    await s.tick()
    await s.tick()
    expect(s.writes()).toEqual(before)
  })

  test('what was kept goes with the project, the account and the team', async () => {
    const { project } = await started()

    await s.sweep()
    await PROJECT_ISSUE_TASKS_TEAM_DATA.eraseAccount!(ana)
    expect(await taskLinks().countDocuments({})).toBe(0)
    await removeProjectSync(team, project._id)
    expect(await issueConsents().countDocuments({})).toBe(0)
  })
})
