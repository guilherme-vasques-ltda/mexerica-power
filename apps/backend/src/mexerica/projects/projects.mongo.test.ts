import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'
import { instructionsUpdate, loadInstructionsBlock } from '@/lib/instructions/prompt'

import { PROJECTS_TEAM_DATA } from '../team-data/projects-data'

import { moveBot, placeNewTask } from './conversation'
import { projectBlock } from './prompt'
import { firstRuleReceipt, projectRulePreview } from './rule-receipt'
import { mongoProjectStore as store, projects } from './store'

import type { ProjectDoc } from './schema'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const at = new Date('2026-12-12T18:00:00Z')
const opening = { messages: [{ id: 'm1', role: 'user' as const, parts: [] }] }

function project(over: Partial<ProjectDoc> = {}): ProjectDoc {
  return {
    _id: randomUUID(),
    teamId: team,
    name: 'Power',
    folder: `power-${randomUUID().slice(0, 8)}`,
    repos: [{ fullName: 'acme/app', branch: 'main' }],
    instructions: '',
    visibility: 'team',
    memberIds: [],
    createdBy: ana,
    revision: 1,
    createdAt: at,
    updatedAt: at,
    ...over,
  }
}

async function conversation(over: Record<string, unknown> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: ana,
    teamId: team,
    title: 't',
    firstMessage: '',
    messageCount: 0,
    ...over,
  } as never)

  return sessionId
}

const projectOf = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId }))?.mexericaProjectId

describe.skipIf(!mongoEnabled)('projects in Mongo', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await projects().deleteMany({ teamId: team })
    await agentConversations().deleteMany({ teamId: team })
    await agentMessages().deleteMany({ userId: ana })
    await closeDb()
  })

  test('one folder per team, and changes land only over the revision read', async () => {
    const first = project()

    expect(await store.insert(first)).toBe(true)
    expect(await store.insert(project({ folder: first.folder }))).toBe(false)
    expect((await store.update(team, first._id, 1, { name: 'P2' }, at))?.revision).toBe(2)
    expect(await store.update(team, first._id, 1, { name: 'P3' }, at)).toBeNull()
    expect(await store.get(new ObjectId().toHexString(), first._id)).toBeNull()
  })

  test('an old patch preserves category and clearing unsets just that field', async () => {
    const first = project({ category: { name: 'Parcerias' } })

    expect(await store.insert(first)).toBe(true)
    const renamed = await store.update(team, first._id, 1, { name: 'Novo nome' }, at)

    expect(renamed?.category).toEqual(first.category)
    const cleared = await store.update(team, first._id, 2, { category: null }, at)
    const { category: _, ...otherFields } = first

    expect(cleared).toEqual({ ...otherFields, name: 'Novo nome', revision: 3 })
  })

  test('the Drive folder is kept by an old patch and cleared together with the category', async () => {
    const first = project({ category: 'sales', driveFolder: 'Clientes/Aurora' })

    expect(await store.insert(first)).toBe(true)
    const renamed = await store.update(team, first._id, 1, { name: 'Novo nome' }, at)

    expect(renamed?.driveFolder).toBe('Clientes/Aurora')
    const changed = await store.update(team, first._id, 2, { driveFolder: 'Marca' }, at)

    expect(changed?.driveFolder).toBe('Marca')
    const cleared = await store.update(
      team,
      first._id,
      3,
      { category: null, driveFolder: null },
      at,
    )

    expect(cleared).not.toHaveProperty('driveFolder')
    expect(cleared).not.toHaveProperty('category')
  })

  test('a new task opens in a project its owner sees, once', async () => {
    const open = project()
    const hidden = project({ visibility: 'private', createdBy: bia })

    await store.insert(open)
    await store.insert(hidden)
    const task = await conversation()
    const other = await conversation()

    const place = (sessionId: string, projectId: unknown, over: Record<string, unknown> = {}) =>
      placeNewTask(
        { ...opening, mexericaProjectId: projectId as string, ...over },
        { sessionId, teamId: team, userId: ana, actor: ana },
      )

    expect(await place(other, hidden._id)).toBe(false)
    expect(await place(other, { $ne: 1 })).toBe(false)
    expect(await place(other, open._id, { resume: true })).toBe(false)
    expect(
      await placeNewTask(
        { ...opening, mexericaProjectId: open._id },
        { sessionId: other, teamId: team, userId: ana, actor: bia },
      ),
    ).toBe(false)
    expect(await projectOf(other)).toBeUndefined()
    expect(await place(task, open._id)).toBe(true)
    expect(await place(task, hidden._id)).toBe(false)
    expect(await projectOf(task)).toBe(open._id)

    const block = await projectBlock(await agentConversations().findOne({ sessionId: task }))

    expect(block).toContain('acme/app')

    await agentConversations().updateOne(
      { sessionId: task },
      {
        $set: { workspace: { kind: 'folder', path: '/Users/ana/Clientes/loja', runtimeId: 'r1' } },
      },
    )
    const chosen = await projectBlock(await agentConversations().findOne({ sessionId: task }))

    expect(chosen).toContain('your working directory')
    expect(chosen).not.toContain('/Users/ana')
  })

  test('only its owner moves a Bot, and a task is no Bot', async () => {
    const open = project()

    await store.insert(open)
    const bot = await conversation({ avatar: '05-rembrandt' })
    const task = await conversation()

    await expect(
      moveBot({ sessionId: bot, teamId: team, userId: bia, projectId: open._id }),
    ).rejects.toThrow()
    await expect(
      moveBot({ sessionId: task, teamId: team, userId: ana, projectId: open._id }),
    ).rejects.toThrow()
    await moveBot({ sessionId: bot, teamId: team, userId: ana, projectId: open._id })
    expect(await projectOf(bot)).toBe(open._id)
    await moveBot({ sessionId: bot, teamId: team, userId: ana, projectId: null })
    expect(await projectOf(bot)).toBeUndefined()
  })

  test('a Bot others talk to joins only a project the whole team sees', async () => {
    const teamWide = project()
    const mine = project({ visibility: 'private' })
    const listed = project({ visibility: 'members', memberIds: [bia] })

    for (const doc of [teamWide, mine, listed]) await store.insert(doc)
    for (const sharing of [
      { public: true },
      { kind: 'channel' },
      { participantIds: [ana, bia] },
      { generalAccess: 'reply' },
    ]) {
      const bot = await conversation({ avatar: '05-rembrandt', ...sharing })

      for (const hidden of [mine, listed])
        await expect(
          moveBot({ sessionId: bot, teamId: team, userId: ana, projectId: hidden._id }),
        ).rejects.toMatchObject({ status: 409 })
      expect(await projectOf(bot)).toBeUndefined()
      await moveBot({ sessionId: bot, teamId: team, userId: ana, projectId: teamWide._id })
      expect(await projectOf(bot)).toBe(teamWide._id)
    }
    const alone = await conversation({ avatar: '05-rembrandt', participantIds: [ana] })

    await moveBot({ sessionId: alone, teamId: team, userId: ana, projectId: mine._id })
    expect(await projectOf(alone)).toBe(mine._id)
  })

  test('a queued or warm turn uses the rule only through the saved zone’s last instant', async () => {
    const privateProject = project({
      visibility: 'private',
      rules: [
        { id: randomUUID(), text: 'Always check the tests.', active: true },
        {
          id: randomUUID(),
          text: 'Advertise free shipping.',
          active: true,
          expiry: { date: '2026-12-31', timeZone: 'America/Sao_Paulo' },
        },
      ],
    })

    await store.insert(privateProject)
    const task = await conversation({ mexericaProjectId: privateProject._id })

    try {
      setSystemTime(new Date('2027-01-01T02:59:59.999Z'))
      const startup = await loadInstructionsBlock(team, ana, task)

      expect(startup).toContain('Always check the tests.')
      expect(startup).not.toContain('Advertise free shipping.')
      const first = await instructionsUpdate(team, ana, task, true)

      expect(first.text).toContain('Advertise free shipping.')
      expect(first.text).toContain('Always check the tests.')
      await first.given()

      setSystemTime(new Date('2027-01-01T03:00:00.000Z'))
      const warm = await instructionsUpdate(team, ana, task, false)

      expect(warm.text).toContain('earlier <nuphos_instructions>')
      expect(warm.text).toContain('<mexerica_project>')
      expect(warm.text).toContain('Always check the tests.')
      expect(warm.text).not.toContain('Advertise free shipping.')
      await warm.given()
      expect((await instructionsUpdate(team, ana, task, true)).text).toBe('')
      expect((await instructionsUpdate(team, ana, task, false)).text).toBe('')
    } finally {
      setSystemTime()
    }
  })

  test('a first request records the revisions sent, once, after the runtime accepts', async () => {
    const rule = { id: randomUUID(), text: 'The rule at preview time.', active: true, revision: 1 }
    const privateProject = project({ visibility: 'private', rules: [rule] })
    const author = { teamId: team, userId: ana, role: 'EDITOR' as const }
    const outsider = { ...author, userId: bia, role: 'ADMINISTRATOR' as const }

    await store.insert(privateProject)
    const task = await conversation({ generalAccess: 'none' })
    const body = { ...opening, mexericaProjectId: privateProject._id }
    const { id: messageId } = body.messages[0]!

    await placeNewTask(body, { sessionId: task, teamId: team, userId: ana, actor: ana })
    await agentMessages().insertOne({
      sessionId: task,
      userId: ana,
      messageId,
      role: 'user',
      index: 0,
      parts: [],
      createdAt: at,
      updatedAt: at,
    })
    expect(await projectRulePreview(store, author, privateProject._id)).toEqual({
      rules: [{ text: rule.text }],
    })
    expect(await firstRuleReceipt(store, author, privateProject._id, task)).toEqual({
      available: false,
    })
    await expect(projectRulePreview(store, outsider, privateProject._id)).rejects.toThrow(
      'Project not found',
    )

    const current = { ...rule, text: 'The rule at delivery time.', revision: 2 }
    const draft = { id: randomUUID(), text: 'Draft rule.', active: false, revision: 2 }
    const expired = {
      id: randomUUID(),
      text: 'Expired rule.',
      active: true,
      revision: 2,
      expiry: { date: '2020-01-01', timeZone: 'UTC' },
    }

    await store.update(team, privateProject._id, 1, { rules: [current, draft, expired] }, at)
    const startup = await loadInstructionsBlock(team, ana, task, undefined, false, true)

    expect(startup).not.toContain(current.text)
    const accepted = await instructionsUpdate(team, ana, task, true, false, messageId)

    expect(accepted.text).toContain(current.text)
    expect(accepted.text).not.toContain(rule.text)
    expect(accepted.text).not.toContain(draft.text)
    expect(accepted.text).not.toContain(expired.text)
    expect(await firstRuleReceipt(store, author, privateProject._id, task)).toEqual({
      available: false,
    })

    await accepted.given()
    expect(await firstRuleReceipt(store, author, privateProject._id, task)).toEqual({
      available: true,
      rules: [{ text: current.text }],
    })
    expect((await agentConversations().findOne({ sessionId: task }))?.openingProjectRules).toEqual({
      messageId,
      included: [{ id: rule.id, revision: 2 }],
    })
    const latest = { ...current, text: 'Latest wording.', revision: 3 }

    await store.update(team, privateProject._id, 2, { rules: [latest] }, at)
    await (await instructionsUpdate(team, ana, task, false, false, messageId)).given()
    expect(await firstRuleReceipt(store, author, privateProject._id, task)).toEqual({
      available: true,
      rules: [{ changed: true }],
    })
    await expect(firstRuleReceipt(store, outsider, privateProject._id, task)).rejects.toThrow(
      'Project not found',
    )
    await agentConversations().updateOne({ sessionId: task }, { $set: { generalAccess: 'view' } })
    await expect(firstRuleReceipt(store, author, privateProject._id, task)).rejects.toThrow(
      'Project not found',
    )
    await agentConversations().updateOne({ sessionId: task }, { $set: { generalAccess: 'none' } })
    await store.update(team, privateProject._id, 3, { visibility: 'team' }, at)
    await expect(firstRuleReceipt(store, author, privateProject._id, task)).rejects.toThrow(
      'Project not found',
    )
  })

  test('a block disappears once its owner can no longer see the project', async () => {
    const shared = project({ visibility: 'members', createdBy: bia, memberIds: [ana] })

    await store.insert(shared)
    const task = await conversation({ mexericaProjectId: shared._id })

    expect(await projectBlock(await agentConversations().findOne({ sessionId: task }))).not.toBe('')
    await store.update(team, shared._id, 1, { memberIds: [] }, at)
    expect(await projectBlock(await agentConversations().findOne({ sessionId: task }))).toBe('')

    const teamWide = project()

    await store.insert(teamWide)
    const bot = await conversation({ avatar: '05-rembrandt', public: true })

    await moveBot({ sessionId: bot, teamId: team, userId: ana, projectId: teamWide._id })
    expect(await projectBlock(await agentConversations().findOne({ sessionId: bot }))).not.toBe('')
    await store.update(team, teamWide._id, 1, { visibility: 'private' }, at)
    expect(await projectBlock(await agentConversations().findOne({ sessionId: bot }))).toBe('')
  })

  test('a conversation that lost its project is told to stop using what it heard', async () => {
    const shared = project({
      visibility: 'members',
      createdBy: bia,
      memberIds: [ana],
      instructions: 'Piloto aceita 35 dias.',
    })

    await store.insert(shared)
    const task = await conversation({ mexericaProjectId: shared._id })
    const before = await instructionsUpdate(team, ana, task, false)

    expect(before.text).toContain('Piloto aceita 35 dias.')
    await before.given()
    await store.update(team, shared._id, 1, { memberIds: [] }, at)
    const lost = await instructionsUpdate(team, ana, task, false)

    expect(lost.text).toContain('no longer has access to the project it was in')
    expect(lost.text).not.toContain('Piloto aceita 35 dias.')
    expect(lost.text).not.toContain(shared.name)
    await lost.given()
    await store.update(team, shared._id, 2, { memberIds: [ana] }, at)
    const back = await instructionsUpdate(team, ana, task, false)

    expect(back.text).toContain('Piloto aceita 35 dias.')
    expect(back.text).not.toContain('no longer has access')
    expect(await loadInstructionsBlock(team, ana, await conversation())).not.toContain(
      'no longer has access',
    )
  })

  test('erasing a person keeps team projects and drops their own', async () => {
    const person = new ObjectId().toHexString()
    const own = project({ visibility: 'private', createdBy: person })
    const rules = [{ id: randomUUID(), text: 'Regra da pessoa.', active: true }]
    const teamWide = project({ createdBy: person, rules })
    const at = new Date('2026-12-01T00:00:00Z')
    const listed = project({
      visibility: 'members',
      memberIds: [person, bia],
      talkJoined: [
        { userId: person, at },
        { userId: bia, at },
      ],
    })

    for (const doc of [own, teamWide, listed]) await store.insert(doc)
    await PROJECTS_TEAM_DATA.eraseAccount?.(person)

    expect(await store.get(team, own._id)).toBeNull()
    expect((await store.get(team, teamWide._id))?.createdBy).toBe('')
    expect(await store.get(team, teamWide._id)).not.toHaveProperty('rules')
    expect((await store.get(team, listed._id))?.memberIds).toEqual([bia])
    expect((await store.get(team, listed._id))?.talkJoined).toEqual([{ userId: bia, at }])
  })

  test('erasing the team drops all its projects', async () => {
    const otherTeam = new ObjectId().toHexString()
    const kept = project({ teamId: otherTeam })

    await store.insert(kept)
    await PROJECTS_TEAM_DATA.eraseTeam?.(team)
    expect(await store.list(team)).toEqual([])
    expect(await store.get(otherTeam, kept._id)).not.toBeNull()
    await projects().deleteMany({ teamId: otherTeam })
  })
})
