import { expect } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { teams } from '@/lib/identity/shared'
import { LINEAR_TEAM_DATA } from '@/mexerica/team-data/linear-data'

import { setAccountBot } from './grants'
import { linearGrants, linearItemLinks } from './store'
import { confirmLinearTask, previewLinearTask } from './task-service'

import type { TaskConfirmInput } from './task-contract'
import type { taskFixture } from './task.fixture'
import type { Hono } from 'hono'

type Fixture = Awaited<ReturnType<typeof taskFixture>>
const denied = { code: 'linear_task_destination_unavailable' }

export async function verifyTaskRoles(
  f: Fixture,
  app: Pick<Hono, 'request'>,
  input: TaskConfirmInput,
) {
  const post = (path: 'preview' | 'confirm', body: unknown) =>
    app.request(`/task/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  const team = { _id: new ObjectId(f.owner.teamId), 'members.userId': new ObjectId(f.owner.userId) }

  expect((await post('preview', f.source)).status).toBe(200)
  for (const role of [undefined, 'UNKNOWN', 'VIEWER']) {
    await teams().updateOne(
      team,
      role === undefined
        ? { $unset: { 'members.$.role': '' } }
        : { $set: { 'members.$.role': role } },
    )
    for (const response of [await post('preview', f.source), await post('confirm', input)]) {
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual(denied)
    }
  }
  expect(await linearItemLinks().countDocuments({ teamId: f.owner.teamId })).toBe(0)
  expect(f.inputs).toEqual([])
  await teams().updateOne(team, { $set: { 'members.$.role': 'ADMINISTRATOR' } })
  expect((await post('preview', f.source)).status).toBe(200)
  expect((await post('confirm', { ...input, moveIssue: false })).status).toBe(200)
}

export async function verifyTaskBotPermissions(f: Fixture, input: TaskConfirmInput) {
  const bot = { teamId: f.owner.teamId, sessionId: f.botId }
  const rejected = async () => {
    expect(await previewLinearTask(f.owner, f.source, f)).toMatchObject({ kind: 'draft', bots: [] })
    expect(
      await confirmLinearTask(f.owner, input, f).catch((error: unknown) => error),
    ).toMatchObject(denied)
  }

  await setAccountBot(f.owner, f.source.accountId, f.botId, [])
  const grant = { teamId: f.owner.teamId, userId: f.owner.userId, account: f.source.accountId }

  await linearGrants().updateOne(grant, { $unset: { membership: '' } })
  await rejected()
  await linearGrants().updateOne(grant, { $set: { membership: 1 } })
  await rejected()
  await setAccountBot(f.owner, f.source.accountId, f.botId, ['read'])

  await agentConversations().updateOne(bot, { $unset: { generalAccess: '' } })
  await rejected()
  await agentConversations().updateOne(bot, { $set: { generalAccess: 'view' } })
  await rejected()
  await agentConversations().updateOne(bot, {
    $set: {
      generalAccess: 'none',
      'credentialAccess.personalCredentialIds': [],
    },
  })
  await rejected()
  await agentConversations().updateOne(bot, {
    $set: { 'credentialAccess.personalCredentialIds': 'linear' },
  })
  await rejected()
  expect(await linearItemLinks().countDocuments({ teamId: f.owner.teamId })).toBe(0)
  expect(f.inputs).toEqual([])
}

export async function verifyArchivedTask(f: Fixture, input: TaskConfirmInput) {
  const { sessionId } = await confirmLinearTask(f.owner, { ...input, moveIssue: false }, f)
  const task = { teamId: f.owner.teamId, sessionId }

  await agentConversations().updateOne(task, { $set: { archivedAt: new Date() } })
  expect(
    await previewLinearTask(f.owner, f.source, f).catch((error: unknown) => error),
  ).toMatchObject(denied)
  expect(await confirmLinearTask(f.owner, input, f).catch((error: unknown) => error)).toMatchObject(
    denied,
  )
  expect(f.inputs).toEqual([])
  expect(await linearItemLinks().countDocuments({ ...task, kind: 'task-start' })).toBe(1)
  await agentConversations().updateOne(task, { $unset: { archivedAt: '' } })
  expect(await previewLinearTask(f.owner, f.source, f)).toEqual({ kind: 'existing', sessionId })

  const registry = LINEAR_TEAM_DATA.find((row) => row.collection === 'mexerica_linear_item_links')

  await registry?.eraseTeam?.(f.owner.teamId)
  expect(await linearItemLinks().countDocuments({ ...task, kind: 'task-start' })).toBe(0)
}
