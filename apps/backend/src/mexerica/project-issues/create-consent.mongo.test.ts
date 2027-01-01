// The second yes: creating issues is answered by each person, also by who said yes before creation
// was switched on.
import { describe, expect, test } from 'bun:test'

import { updateConversationTitle } from '@/lib/agent/db'

import { ana, bia, issueHarness } from './tests/project-issues.harness.fixture'
import { authorize } from './sync-gate'
import { pull, syncHarness } from './sync.harness.fixture'

const h = issueHarness()
const s = syncHarness(h)
const count = (name: string) => s.writes().filter((each) => each === name).length
const created = () => count('ProjectIssuesCreate')

async function setup() {
  const linked = await h.linked({ kind: 'team', id: h.linear().red })
  const { base, project, put } = linked
  const generation = put.link.generation as string
  let revision = 1

  await h.addKey(bia, [h.linear().red])
  const creation = async (createIssue: boolean, enabled = true) => {
    const sync = { enabled, createIssue }

    await h.as({ userId: ana })('PATCH', `${base}/link`, { sync, expectedRevision: revision++ })
  }
  const say = (userId: string, body: { allowed: boolean; create?: boolean; creating?: boolean }) =>
    h.as({ userId })('PUT', `${base}/consent`, { ...body, generation })
  const state = async (userId: string) =>
    (await h.as({ userId })('GET', `${base}/link`)).body as Record<string, unknown>
  /** A Task started now, not a moment ahead as the harness makes them. */
  const earlier = async (owner: string, over: Record<string, unknown> = {}) => {
    const sessionId = await s.addTask(project._id, owner, { createdAt: new Date(), ...over })

    await Bun.sleep(5)

    return sessionId
  }

  return { ...linked, creation, say, state, earlier }
}

/** Bia says yes while creation is off; Ana switches it on afterwards. */
async function saidBefore() {
  const at = await setup()

  await at.creation(false)
  await at.say(bia, { allowed: true })
  await at.creation(true)

  return at
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a yes from who only reads', () => {
  test('is refused and never counts later, and a no is taken', async () => {
    const { base, put, state, earlier } = await setup()
    const generation = put.link.generation as string
    const viewer = h.as({ userId: bia, role: 'VIEWER' })
    const say = async (body: object) =>
      (await viewer('PUT', `${base}/consent`, { ...body, generation })).status

    expect(await say({ allowed: true, creating: true })).toBe(403)
    expect(await say({ allowed: true })).toBe(403)
    expect(await say({ allowed: true, create: true })).toBe(403)
    expect((await state(bia)).consent).toBe('unset')
    await earlier(bia)
    await s.tick()
    expect(created()).toBe(0)
    expect(await say({ allowed: false })).toBe(200)
    expect((await state(bia)).consent).toBe('no')
  })
})

const carrying = (issueId: string) => ({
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
    pull(1, 'open'),
  ],
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('creating issues needs its own yes', () => {
  test('a yes given before creation creates nothing, and updates go on', async () => {
    const at = await saidBefore()
    const issue = h.linear().issues[1]!
    const bare = await s.addTask(at.project._id, bia)

    await s.addTask(at.project._id, bia, carrying(issue.id))
    await s.sweep()
    await s.tick()
    expect(created()).toBe(0)
    expect(await s.ledger(bare)).toBeNull()
    expect(count('ProjectIssuesAttach')).toBe(1)
    expect(await at.state(bia)).toMatchObject({ consent: 'yes', create: 'unset', askCreate: true })
  })

  test('answered yes, only Tasks started after it get an issue', async () => {
    const at = await saidBefore()
    const before = await at.earlier(bia)

    expect((await at.say(bia, { allowed: true, create: true })).status).toBe(200)
    const after = await s.addTask(at.project._id, bia)

    await s.sweep()
    await s.tick()
    expect(created()).toBe(1)
    expect(await s.ledger(before)).toBeNull()
    expect((await s.ledger(after))!.issueId).toBeString()
    expect(await at.state(bia)).toMatchObject({ create: 'yes', askCreate: false })
  })

  test('answered no, nothing is created and the switch does not ask again', async () => {
    const at = await saidBefore()

    await at.say(bia, { allowed: true, create: false })
    await at.creation(false)
    await at.creation(true)
    await s.addTask(at.project._id, bia)
    await s.sweep()
    expect(created()).toBe(0)
    expect(await at.state(bia)).toMatchObject({ consent: 'yes', create: 'no', askCreate: false })
  })

  test('whoever switches it on is not asked, if their own yes counts', async () => {
    const at = await setup()

    await at.creation(false)
    await at.say(ana, { allowed: false })
    await at.say(ana, { allowed: true })
    expect(await at.state(ana)).toMatchObject({ create: 'unset', askCreate: false })
    await at.creation(true)
    await s.addTask(at.project._id, ana)
    await s.sweep()
    expect(created()).toBe(1)
    expect(await at.state(ana)).toMatchObject({ create: 'yes', askCreate: false })
  })

  test('turning the updates back on keeps a no about creating', async () => {
    const at = await setup()

    await at.say(ana, { allowed: true, create: false })
    await at.creation(true, false)
    await at.creation(true)
    await s.addTask(at.project._id, ana)
    await s.sweep()
    expect(created()).toBe(0)
    expect(await at.state(ana)).toMatchObject({ create: 'no', askCreate: false })
  })

  test('switching it on gives no answer to who has not said yes', async () => {
    const at = await setup()

    await at.creation(false)
    await at.say(ana, { allowed: false })
    await at.creation(true)
    expect(await at.state(ana)).toMatchObject({ consent: 'no', create: 'unset', askCreate: false })
    expect((await at.say(ana, { allowed: true, create: true })).status).toBe(409)
    expect((await at.say(ana, { allowed: false, create: false })).status).toBe(400)
  })

  test('a yes to a question that did not speak of creating leaves that open', async () => {
    const at = await setup()

    await at.say(bia, { allowed: true })
    await s.addTask(at.project._id, bia)
    await s.sweep()
    expect(created()).toBe(0)
    expect(await at.state(bia)).toMatchObject({ create: 'unset', askCreate: true })
  })

  test('a no to creating stays through the general switch and the project switch', async () => {
    const at = await setup()

    for (const who of [ana, bia]) {
      await at.say(who, { allowed: true, creating: true })
      await at.say(who, { allowed: true, create: false })
      await at.say(who, { allowed: false })
      await at.say(who, { allowed: true })
    }
    await at.creation(false)
    await at.creation(true)
    for (const who of [ana, bia]) {
      await s.addTask(at.project._id, who)
      expect(await at.state(who)).toMatchObject({ create: 'no', askCreate: false })
    }
    await s.sweep()
    expect(created()).toBe(0)
  })

  test('a yes to a question that spoke of creating answers both', async () => {
    const at = await setup()

    await at.say(bia, { allowed: true, creating: true })
    expect(await at.state(bia)).toMatchObject({ create: 'yes', askCreate: false })
  })

  test('an answer withdrawn after the Task was found writes nothing', async () => {
    const at = await saidBefore()

    await at.say(bia, { allowed: true, create: true })
    const task = await s.addTask(at.project._id, bia, { title: 'raw', titleNamed: undefined })

    await s.sweep()
    const ledger = (await s.ledger(task))!

    expect(ledger.issueId).toBeNull()
    await expect(authorize(ledger._id, null, 'create')).resolves.toBeDefined()
    await at.say(bia, { allowed: true, create: false })
    await expect(authorize(ledger._id, null, 'create')).rejects.toMatchObject({
      code: 'no_create_consent',
    })
    await updateConversationTitle(task, bia, 'Named by the agent')
    await s.tick()
    expect(s.writes()).toEqual([])
  })
})
