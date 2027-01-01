// A project linked to Linear (MEP-2773), through the routes. Fictitious data, simulated Linear.
import { randomUUID } from 'node:crypto'

import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { encryptLinearSecret } from '@/lib/byos/secrets'
import { personalCredentials } from '@/models'

import { linearKeys } from '../linear/store'
import { projectDataDeps } from '../projects/cleanup'
import { deleteProject } from '../projects/service'
import { mongoProjectStore } from '../projects/store'
import { PROJECT_ISSUE_LINKS_TEAM_DATA } from '../team-data/project-issues-data'
import { PROJECTS_TEAM_DATA } from '../team-data/projects-data'

import {
  ana,
  at,
  bia,
  caio,
  dora,
  issueHarness,
  team,
} from './tests/project-issues.harness.fixture'
import { projectIssueLinks } from './store'

import type { fakeWorkspace } from './project-issues.fixture'

describe.skipIf(!process.env.TEST_MONGODB_URI)('project issues from Linear', () => {
  const { linear: current, addKey, addTeamWorkspace, addProject, as, linked } = issueHarness()
  let linear: ReturnType<typeof fakeWorkspace>

  beforeEach(() => {
    linear = current()
  })

  const titles = (body: any) => body.issues.map((each: any) => each.title).sort()

  test('each scope lists only its own issues and its name', async () => {
    const cases = [
      [{ kind: 'team', id: linear.red }, 'Red team', ['red launch', 'red only']],
      [{ kind: 'project', id: linear.launch }, 'Launch', ['red launch']],
      [{ kind: 'all' }, 'Sample org', ['blue secret', 'red launch', 'red only']],
    ] as const

    for (const [scope, name, expected] of cases) {
      await linearKeys().deleteMany({ teamId: team })
      const { base, put } = await linked(scope)

      expect(put).toEqual({
        linked: true,
        access: 'ok',
        canEdit: true,
        canWrite: true,
        consent: 'yes',
        create: 'yes',
        askCreate: false,
        link: {
          kind: scope.kind,
          id: 'id' in scope ? scope.id : null,
          name,
          organization: 'Sample org',
          revision: 1,
          generation: expect.any(String),
          sync: { enabled: true, createIssue: true },
        },
      })
      const list = await as({ userId: ana })('GET', base)

      expect(titles(list.body)).toEqual([...expected])
      expect(list.body.nextCursor).toBeNull()
      const meta = await as({ userId: ana })('GET', `${base}/meta`)

      expect(meta.status).toBe(200)
      expect(meta.body.teams[0].states[0]).toMatchObject({ color: '#f80', type: 'started' })
      expect(meta.body.teams[0].labels).toEqual([{ id: 'l1', name: 'Bug', color: '#f00' }])
    }
  })

  test('no filter leaves the scope, even if Linear answered wider', async () => {
    const { base } = await linked({ kind: 'team', id: linear.red })
    const call = as({ userId: ana })
    const blueIssue = linear.issues[2]

    for (const query of [`project=none`, `q=secret`, `project=${linear.launch},none`]) {
      const list = await call('GET', `${base}?${query}`)

      expect(list.status).toBe(200)
      expect(titles(list.body)).not.toContain('blue secret')
      const sent = linear.calls.findLast((each) => each.operation === 'ProjectIssuesList')!

      expect((sent.variables.filter as { and: unknown[] }).and[0]).toEqual({
        team: { id: { eq: linear.red } },
      })
    }
    expect((await call('GET', `${base}?team=${linear.blue}`)).status).toBe(400)
    expect((await call('GET', `${base}?limit=51`)).status).toBe(400)
    linear.faults.ignoreFilter = true
    expect(titles((await call('GET', base)).body)).toEqual(['red launch', 'red only'])
    expect((await call('GET', `${base}/${blueIssue.id}`)).status).toBe(404)
  })

  test('the list can be narrowed to kinds of state, inside the scope', async () => {
    const { base } = await linked({ kind: 'team', id: linear.red })
    const call = as({ userId: ana })

    linear.issues[0].stateType = 'backlog'
    expect(titles((await call('GET', `${base}?stateType=backlog`)).body)).toEqual(['red launch'])
    expect(titles((await call('GET', `${base}?stateType=started,completed`)).body)).toEqual([
      'red only',
    ])
    expect((await call('GET', `${base}?stateType=nope`)).status).toBe(400)
  })

  test('an issue outside the scope is 404 to read and to change, though Linear shows it', async () => {
    const { base } = await linked({ kind: 'project', id: linear.launch })
    const call = as({ userId: ana })
    const [inside, outside] = [linear.issues[0], linear.issues[1]]
    const detail = await call('GET', `${base}/${inside.id}`)

    expect(detail.status).toBe(200)
    expect(detail.body.issue.description).toBe('body')
    expect(detail.body.children).toEqual([])
    expect(detail.body.comments).toEqual({ nodes: [], nextCursor: null })
    for (const [method, path, body] of [
      ['GET', `${base}/${outside.id}`, undefined],
      ['PATCH', `${base}/${outside.id}`, { title: 'x' }],
      ['POST', `${base}/${outside.id}/comments`, { id: randomUUID(), body: 'x' }],
    ] as const) {
      const res = await call(method, path, body)

      expect([method, res.status, res.body.error?.code ?? res.body.code]).toEqual([
        method,
        404,
        'linear_not_found',
      ])
    }
    expect(outside.title).toBe('red only')
    expect(linear.comments.size).toBe(0)
    const moved = await call('PATCH', `${base}/${inside.id}`, { projectId: null })

    expect(moved.status).toBe(400)
  })

  test('two people see what their own accounts see', async () => {
    const { base } = await linked({ kind: 'all' })
    const bias = await addKey(bia, [linear.red])

    expect(titles((await as({ userId: ana })('GET', base)).body)).toHaveLength(3)
    expect(titles((await as({ userId: bia })('GET', base)).body)).toEqual([
      'red launch',
      'red only',
    ])
    expect(linear.calls.at(-1)!.token).toBe(bias.token)
  })

  test('someone without access gets no name, title or count', async () => {
    const { base, project } = await linked({ kind: 'team', id: linear.blue })
    const caios = as({ userId: caio })
    const expected = { linked: true, access: 'none', canEdit: false }

    expect((await caios('GET', `${base}/link`)).body).toEqual(expected)
    expect((await caios('GET', base)).status).toBe(404)
    // An account of the same organization that is not in the private team learns nothing either.
    await addKey(caio, [linear.red])
    expect((await caios('GET', `${base}/link`)).body).toEqual({ ...expected, connected: true })
    expect((await caios('GET', base)).body).toEqual({ issues: [], nextCursor: null })
    // Another organization's account is not used at all.
    await addKey(dora, [linear.blue], randomUUID())
    expect((await as({ userId: dora })('GET', `${base}/link`)).body.access).toBe('none')
    // The answer is the same as above, so it does not tell which organization the link is in.
    expect((await as({ userId: dora })('GET', `${base}/link`)).body).toEqual({
      ...expected,
      connected: true,
    })
    const stored = await projectIssueLinks().findOne({ projectId: project._id })

    expect(JSON.stringify(stored)).not.toContain('Blue')
  })

  test('the team workspace serves only who has no account of their own', async () => {
    const { base } = await linked({ kind: 'all' })

    await addTeamWorkspace([linear.red, linear.blue])
    expect((await as({ userId: bia })('GET', base)).status).toBe(200)
    expect(linear.calls.at(-1)!.token).toBe('synthetic_workspace')
    const own = await addKey(caio, [linear.red])

    await linearKeys().updateOne({ _id: own._id }, { $set: { status: 'reconnect' } })
    const before = linear.calls.length
    const list = await as({ userId: caio })('GET', base)
    const link = await as({ userId: caio })('GET', `${base}/link`)

    expect(list.status).toBe(409)
    expect(JSON.stringify(list.body)).toContain('linear_reconnect')
    expect(link.body).toEqual({ linked: true, access: 'reconnect', canEdit: false })
    expect(linear.calls).toHaveLength(before)
  })

  async function addOAuth(userId: string, teamIds: string[], workspaceId: string) {
    const token = `synthetic_oauth_${userId}`

    linear.addPerson(token, teamIds)
    await personalCredentials().insertOne({
      _id: new ObjectId(),
      userId,
      provider: 'linear',
      providerUserId: `viewer-${userId}`,
      login: 'Person',
      workspaceId,
      encryptedAccessToken: encryptLinearSecret(token),
      encryptedRefreshToken: null,
      accessTokenExpiresAt: new Date(Date.now() + 3600_000),
      createdAt: at,
      updatedAt: at,
    } as never)

    return token
  }

  const tokensSince = (from: number) => linear.calls.slice(from).map((each) => each.token)

  test('a refusal of the own account never falls back to the team workspace', async () => {
    const { base } = await linked({ kind: 'team', id: linear.blue })

    await addTeamWorkspace([linear.red, linear.blue])
    const own = await addKey(bia, [linear.red])
    const call = as({ userId: bia })
    const before = linear.calls.length
    const blueIssue = linear.issues[2]

    // Linear does not show this account the team.
    expect((await call('GET', `${base}/link`)).body).toEqual({
      linked: true,
      access: 'none',
      canEdit: false,
      connected: true,
    })
    expect((await call('GET', base)).body.issues).toEqual([])
    expect((await call('GET', `${base}/${blueIssue.id}`)).status).toBe(404)
    // Linear refuses the key: asked to reconnect, then and afterwards.
    linear.refused.add(own.token)
    for (const _ of [1, 2]) {
      const res = await call('GET', base)

      expect([res.status, JSON.stringify(res.body).includes('linear_reconnect')]).toEqual([
        409,
        true,
      ])
    }
    expect(tokensSince(before)).not.toContain('synthetic_workspace')
  })

  test('an own grant without an organization counts as their own', async () => {
    const { base } = await linked({ kind: 'all' })

    await addTeamWorkspace([linear.red, linear.blue])
    const token = await addOAuth(bia, [linear.red], '')
    const before = linear.calls.length

    expect(titles((await as({ userId: bia })('GET', base)).body)).toEqual([
      'red launch',
      'red only',
    ])
    linear.refused.add(token)
    expect((await as({ userId: bia })('GET', base)).status).toBe(409)
    expect((await as({ userId: bia })('GET', base)).status).toBe(409)
    expect(tokensSince(before)).not.toContain('synthetic_workspace')
  })

  test('the same issue asked back to back answers each person by their own access', async () => {
    const { base } = await linked({ kind: 'all' })
    const blueIssue = linear.issues[2]

    await addKey(bia, [linear.red])
    const anas = await as({ userId: ana })('GET', `${base}/${blueIssue.id}`)
    const bias = await as({ userId: bia })('GET', `${base}/${blueIssue.id}`)
    const again = await as({ userId: ana })('GET', `${base}/${blueIssue.id}`)

    expect([anas.status, bias.status, again.status]).toEqual([200, 404, 200])
  })

  test('outside the link, nonexistent and unreadable are the same 404', async () => {
    const { base } = await linked({ kind: 'team', id: linear.red })

    await addKey(bia, [linear.blue])
    const answers = [
      await as({ userId: ana })('GET', `${base}/${linear.issues[2].id}`),
      await as({ userId: ana })('GET', `${base}/${randomUUID()}`),
      await as({ userId: bia })('GET', `${base}/${linear.issues[0].id}`),
      await as({ userId: caio })('GET', `${base}/${linear.issues[0].id}`),
    ]
    const shape = ({ status, body }: (typeof answers)[number]) => {
      const { requestId: _, ...rest } = body.error ?? body

      return [status, rest]
    }

    for (const answer of answers) expect(shape(answer)).toEqual(shape(answers[0]!))
    expect(answers[0]!.status).toBe(404)
  })

  test('the team workspace never shows a private Linear team', async () => {
    const { base, project } = await linked({ kind: 'all' })

    linear.closed.add(linear.blue)
    for (const each of linear.issues.slice(1)) each.parentId = linear.issues[0].id
    await addTeamWorkspace([linear.red, linear.blue])
    const call = as({ userId: bia })
    const [redIssue, blueIssue] = [linear.issues[0], linear.issues[2]]

    expect(titles((await call('GET', base)).body)).toEqual(['red launch', 'red only'])
    linear.faults.ignoreFilter = true
    expect(titles((await call('GET', base)).body)).toEqual(['red launch', 'red only'])
    const detail = await call('GET', `${base}/${redIssue.id}`)

    expect(detail.body.children.map((each: any) => each.title)).toEqual(['red only'])
    expect(JSON.stringify(detail.body)).not.toContain('visibility')
    expect((await call('GET', `${base}/${blueIssue.id}`)).status).toBe(404)
    const meta = await call('GET', `${base}/meta`)

    expect(meta.body.teams.map((each: any) => each.key)).toEqual(['RED'])
    const account = (await call('GET', `${base}/options`)).body.accounts[0]
    const options = await call('GET', `${base}/options?accountId=${encodeURIComponent(account.id)}`)

    expect(options.body.teams.nodes.map((each: any) => each.key)).toEqual(['RED'])
    await projectIssueLinks().updateOne(
      { projectId: project._id },
      { $set: { scope: { kind: 'team', id: linear.blue } } },
    )
    expect((await call('GET', `${base}/link`)).body).toEqual({
      linked: true,
      access: 'none',
      canEdit: false,
    })
    expect((await call('GET', `${base}/meta`)).status).toBe(404)
    // With their own account, a member of the private team sees it.
    expect(titles((await as({ userId: ana })('GET', base)).body)).toContain('blue secret')
  })

  test('the team workspace reads and never writes', async () => {
    const { base } = await linked({ kind: 'all' })

    await addTeamWorkspace([linear.red, linear.blue])
    const call = as({ userId: bia })
    const issue = linear.issues[0]
    const before = linear.calls.length
    const id = randomUUID()

    for (const [method, path, body] of [
      ['POST', base, { id, title: 'x', teamId: linear.red }],
      ['PATCH', `${base}/${issue.id}`, { title: 'x' }],
      ['POST', `${base}/${issue.id}/comments`, { id, body: 'x' }],
    ] as const) {
      const res = await call(method, path, body)

      expect([method, res.status]).toEqual([method, 403])
      expect(JSON.stringify(res.body)).toContain('linear_own_account_required')
    }
    expect(linear.calls).toHaveLength(before)
    expect((await call('GET', `${base}/link`)).body).toMatchObject({
      access: 'ok',
      canWrite: false,
    })
    await addKey(caio, [linear.red])
    const own = await as({ userId: caio })('GET', `${base}/link`)
    const viewer = await as({ userId: caio, role: 'VIEWER' })('GET', `${base}/link`)

    expect([own.body.canWrite, viewer.body.canWrite]).toEqual([true, false])
  })

  test('the generation follows the target and never repeats', async () => {
    const { base, key } = await linked({ kind: 'team', id: linear.red })
    const call = as({ userId: ana })
    const generation = async (res: ReturnType<typeof call>) =>
      (await res).body.link.generation as string
    const put = (scope: object, expectedRevision?: number, accountId = key.id) =>
      generation(call('PUT', `${base}/link`, { accountId, scope, expectedRevision }))
    const red = { kind: 'team', id: linear.red }
    const first = await generation(call('GET', `${base}/link`))

    expect(await put(red, 1)).toBe(first)
    const sync = { enabled: false, createIssue: false }

    expect(await generation(call('PATCH', `${base}/link`, { sync, expectedRevision: 2 }))).toBe(
      first,
    )
    const seen = [first, await put({ kind: 'team', id: linear.blue }, 3)]

    seen.push(await put({ kind: 'all' }, 4))
    const elsewhere = await addKey(ana, [linear.red], randomUUID())

    seen.push(await put({ kind: 'all' }, 5, elsewhere.id))
    await call('DELETE', `${base}/link`)
    seen.push(await put(red))
    expect(new Set(seen).size).toBe(seen.length)
  })

  test('a private project is hidden on every route', async () => {
    const { base } = await linked({ kind: 'all' }, { visibility: 'private' })
    const call = as({ userId: bia, role: 'ADMINISTRATOR' })
    const id = randomUUID()

    for (const [method, path, body] of [
      ['GET', base, undefined],
      ['GET', `${base}/link`, undefined],
      ['GET', `${base}/options`, undefined],
      ['GET', `${base}/meta`, undefined],
      ['GET', `${base}/${id}`, undefined],
      ['DELETE', `${base}/link`, undefined],
      [
        'PATCH',
        `${base}/link`,
        { sync: { enabled: false, createIssue: false }, expectedRevision: 1 },
      ],
      ['PUT', `${base}/link`, { accountId: 'key:x', scope: { kind: 'all' } }],
      ['POST', base, { id, title: 'x' }],
      ['PATCH', `${base}/${id}`, { title: 'x' }],
      ['POST', `${base}/${id}/comments`, { id, body: 'x' }],
    ] as const) {
      const res = await call(method, path, body)

      expect([method, path, res.status]).toEqual([method, path, 404])
      expect(JSON.stringify(res.body)).toContain('project_not_found')
    }
  })

  test('a project for chosen people shows its issues to them alone, each by their own account', async () => {
    const { base } = await linked(
      { kind: 'all' },
      { visibility: 'members', memberIds: [caio, dora] },
    )

    await addKey(bia, [linear.red, linear.blue])
    await addKey(caio, [linear.blue])
    const left = as({ userId: bia, role: 'ADMINISTRATOR' })

    for (const path of ['', '/link', '/meta', '/options', '/bots', `/${linear.issues[0].id}`]) {
      const res = await left('GET', `${base}${path}`)

      expect([path, res.status]).toEqual([path, 404])
      expect(JSON.stringify(res.body)).toContain('project_not_found')
    }
    const seen = await as({ userId: caio })('GET', base)

    expect(seen.body.issues.length).toBeGreaterThan(0)
    expect(new Set(seen.body.issues.map((each: { team: { id: string } }) => each.team.id))).toEqual(
      new Set([linear.blue]),
    )
    const none = await as({ userId: dora })('GET', `${base}/link`)

    expect(none.body).toEqual({ linked: true, access: 'none', canEdit: false })
  })

  test('only who edits the project changes the link, on the revision they saw', async () => {
    const { base, key } = await linked({ kind: 'team', id: linear.red })
    const bias = await addKey(bia, [linear.red])
    const editor = as({ userId: bia })
    const owner = as({ userId: ana })
    const sync = { enabled: false, createIssue: true }

    expect(
      (await editor('PUT', `${base}/link`, { accountId: bias.id, scope: { kind: 'all' } })).status,
    ).toBe(403)
    expect((await editor('PATCH', `${base}/link`, { sync, expectedRevision: 1 })).status).toBe(403)
    expect((await editor('DELETE', `${base}/link`)).status).toBe(403)
    const all = { accountId: key.id, scope: { kind: 'all' } }

    expect((await owner('PUT', `${base}/link`, all)).status).toBe(409)
    expect((await owner('PUT', `${base}/link`, { ...all, expectedRevision: 7 })).status).toBe(409)
    const patched = await owner('PATCH', `${base}/link`, { sync, expectedRevision: 1 })

    expect(patched.body.link).toMatchObject({ revision: 2, sync })
    expect((await owner('PATCH', `${base}/link`, { sync, expectedRevision: 1 })).status).toBe(409)
    const replaced = await owner('PUT', `${base}/link`, { ...all, expectedRevision: 2 })

    expect(replaced.body.link).toMatchObject({ kind: 'all', revision: 3, sync })
    expect((await owner('DELETE', `${base}/link`)).status).toBe(204)
    expect((await owner('GET', `${base}/link`)).body).toEqual({
      linked: false,
      access: 'none',
      canEdit: true,
    })
  })

  test('linking needs the team or project to exist for the chosen account', async () => {
    const project = await addProject()
    const key = await addKey(ana, [linear.red])
    const res = await as({ userId: ana })('PUT', `/${project._id}/issues/link`, {
      accountId: key.id,
      scope: { kind: 'team', id: linear.blue },
    })

    expect(res.status).toBe(404)
    expect(await projectIssueLinks().countDocuments({ projectId: project._id })).toBe(0)
    const options = await as({ userId: ana })(
      'GET',
      `/${project._id}/issues/options?accountId=${encodeURIComponent(key.id)}`,
    )

    expect(options.body.accounts).toMatchObject([{ id: key.id, source: 'key', status: 'active' }])
    expect(options.body.teams).toEqual({
      nodes: [{ id: linear.red, key: 'RED', name: 'Red team' }],
      nextCursor: null,
    })
    expect(options.body.projects.nodes).toEqual([{ id: linear.launch, name: 'Launch' }])
  })

  test('an own account without access is told apart from having none', async () => {
    const { base } = await linked({ kind: 'team', id: linear.red })
    const hidden = { linked: true, access: 'none', canEdit: false }
    const link = async (userId: string) => (await as({ userId })('GET', `${base}/link`)).body

    await addKey(bia, [linear.blue])
    expect(await link(bia)).toEqual({ ...hidden, connected: true })
    expect(await link(caio)).toEqual(hidden)
    linear.faults.forbidden = true
    expect(await link(ana)).toEqual({ ...hidden, canEdit: true, connected: true })
    linear.faults.forbidden = false
    linear.closed.add(linear.red)
    await addTeamWorkspace([linear.red])
    expect(await link(caio)).toEqual(hidden)
  })

  test('a viewer reads and writes nothing', async () => {
    const { base } = await linked({ kind: 'all' })

    await addKey(bia, [linear.red])
    const viewer = as({ userId: bia, role: 'VIEWER' })
    const issue = linear.issues[0]
    const id = randomUUID()
    const count = linear.issues.length

    expect((await viewer('GET', base)).status).toBe(200)
    expect((await viewer('GET', `${base}/link`)).body).toMatchObject({
      canWrite: false,
      readOnly: 'role',
    })
    expect((await viewer('POST', base, { id, title: 'x', teamId: linear.red })).status).toBe(403)
    expect((await viewer('PATCH', `${base}/${issue.id}`, { title: 'x' })).status).toBe(403)
    expect((await viewer('POST', `${base}/${issue.id}/comments`, { id, body: 'x' })).status).toBe(
      403,
    )
    expect([linear.issues.length, linear.comments.size, issue.title]).toEqual([
      count,
      0,
      'red launch',
    ])
  })

  test('a repeated create or comment makes one', async () => {
    const { base } = await linked({ kind: 'team', id: linear.red })
    const call = as({ userId: ana })
    const create = { id: randomUUID(), title: 'new one' }
    const comment = { id: randomUUID(), body: 'hello' }
    const issue = linear.issues[0]
    const count = linear.issues.length

    linear.faults.dropAnswerOnce = true
    const first = await call('POST', base, create)
    const again = await call('POST', base, create)

    expect([first.status, again.status]).toEqual([201, 201])
    expect(again.body.issue.id).toBe(create.id)
    expect(linear.issues).toHaveLength(count + 1)
    linear.faults.dropAnswerOnce = true
    const said = await call('POST', `${base}/${issue.id}/comments`, comment)
    const resaid = await call('POST', `${base}/${issue.id}/comments`, comment)

    expect([said.status, resaid.status]).toEqual([201, 201])
    expect(resaid.body.comment).toMatchObject({ id: comment.id, body: 'hello', reactions: [] })
    expect(linear.comments.size).toBe(1)
    const other = await call('POST', `${base}/${linear.issues[1].id}/comments`, comment)

    expect(other.status).toBe(409)
  })

  test('creating stays inside the scope and never hands back an issue from outside it', async () => {
    const { base } = await linked({ kind: 'project', id: linear.launch })
    const call = as({ userId: ana })
    const count = linear.issues.length
    const elsewhere = { id: randomUUID(), title: 'x' }

    for (const body of [
      { ...elsewhere, teamId: linear.blue },
      { ...elsewhere, projectId: randomUUID() },
    ])
      expect((await call('POST', base, body)).status).toBe(400)
    expect(linear.issues).toHaveLength(count)
    const reused = await call('POST', base, { id: linear.issues[2].id, title: 'x' })

    expect(reused.status).toBe(404)
    const made = await call('POST', base, elsewhere)

    expect(made.body.issue).toMatchObject({
      project: { id: linear.launch },
      team: { id: linear.red },
      labels: [],
    })
  })

  test('deleting the project, the team or the account handles the link', async () => {
    const { project, base } = await linked({ kind: 'all' })
    const live = {
      store: mongoProjectStore,
      memberIds: async () => [ana],
      now: () => at,
      ...projectDataDeps,
    }

    await PROJECT_ISSUE_LINKS_TEAM_DATA.eraseAccount!(ana)
    expect((await projectIssueLinks().findOne({ projectId: project._id }))!.linkedBy).toBe('')
    expect((await as({ userId: ana })('GET', base)).status).toBe(200)
    await deleteProject(live, { teamId: team, userId: ana, role: 'EDITOR' }, project._id)
    expect(await projectIssueLinks().countDocuments({ teamId: team })).toBe(0)

    await linearKeys().deleteMany({ teamId: team })
    await linked({ kind: 'all' }, { visibility: 'private' })
    await PROJECTS_TEAM_DATA.eraseAccount!(ana)
    expect(await projectIssueLinks().countDocuments({ teamId: team })).toBe(0)

    await linearKeys().deleteMany({ teamId: team })
    await linked({ kind: 'all' })
    await PROJECT_ISSUE_LINKS_TEAM_DATA.eraseTeam!(team)
    expect(await projectIssueLinks().countDocuments({ teamId: team })).toBe(0)
  })

  test('only the person in the app, and nothing while Linear is switched off', async () => {
    const { base } = await linked({ kind: 'all' })

    expect((await as({ userId: ana, cli: true })('GET', base)).status).toBe(403)
    expect((await as({ userId: ana })('GET', '/capabilities')).body.projectIssues).toBe(1)
    process.env.MEXERICA_LINEAR = 'false'
    for (const path of [base, `${base}/link`, `${base}/options`, `${base}/meta`])
      expect((await as({ userId: ana })('GET', path)).status).toBe(404)
    expect((await as({ userId: ana })('GET', '/capabilities')).body).not.toHaveProperty(
      'projectIssues',
    )
  })
})
