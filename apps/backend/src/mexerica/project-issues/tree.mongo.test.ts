// Sub-issues, comments and reactions of a linked project, through the routes. Simulated Linear.
import { randomUUID } from 'node:crypto'

import { beforeEach, describe, expect, test } from 'bun:test'

import { ana, bia, caio, issueHarness } from './tests/project-issues.harness.fixture'

import type { FakeIssue, fakeWorkspace } from './project-issues.fixture'

describe.skipIf(!process.env.TEST_MONGODB_URI)('sub-issues and comments of a project', () => {
  const { linear: current, addKey, addTeamWorkspace, as, linked } = issueHarness()
  let linear: ReturnType<typeof fakeWorkspace>

  beforeEach(() => {
    linear = current()
  })

  function add(title: string, over: Partial<FakeIssue> = {}) {
    const made = { id: randomUUID(), teamId: linear.red, projectId: null, title, ...over }

    linear.issues.push(made)

    return made
  }

  test('children outside the link or in a private team never appear nor count', async () => {
    const { base } = await linked({ kind: 'team', id: linear.red })
    const root = linear.issues[0]
    const call = as({ userId: ana })

    add('second', { parentId: root.id, order: 2, state: 'canceled' })
    const first = add('first', { parentId: root.id, order: 1, state: 'completed' })

    add('third', { parentId: root.id, order: 3 })
    add('grandchild', { parentId: first.id })
    add('outside', { parentId: root.id, teamId: linear.blue, order: 0, state: 'completed' })
    const row = (await call('GET', base)).body.issues.find((each: any) => each.id === root.id)

    expect(row.subIssues).toEqual({ done: 2, total: 3, more: false })
    const one = await call('GET', `${base}/${root.id}/children?limit=2`)

    expect(one.body.issues.map((each: any) => [each.title, each.parentId])).toEqual([
      ['first', root.id],
      ['second', root.id],
    ])
    expect(one.body.issues[0].subIssues).toEqual({ done: 0, total: 1, more: false })
    const two = await call(
      'GET',
      `${base}/${root.id}/children?limit=2&after=${one.body.nextCursor}`,
    )

    expect(two.body.issues.map((each: any) => each.title)).toEqual(['third'])
    expect(two.body.nextCursor).toBeNull()
  })

  test('the team workspace counts no private team', async () => {
    const { base } = await linked({ kind: 'all' })
    const root = linear.issues[0]

    add('open', { parentId: root.id })
    add('secret', { parentId: root.id, teamId: linear.blue })
    add('hidden parent child', { parentId: linear.issues[2].id })
    linear.closed.add(linear.blue)
    await addTeamWorkspace([linear.red, linear.blue])
    const call = as({ userId: bia })
    const list = (await call('GET', base)).body.issues
    const byTitle = (title: string) => list.find((each: any) => each.title === title)

    expect(byTitle('red launch').subIssues).toEqual({ done: 0, total: 1, more: false })
    expect(byTitle('hidden parent child').parentId).toBeNull()
    const children = await call('GET', `${base}/${root.id}/children`)

    expect(children.body.issues.map((each: any) => each.title)).toEqual(['open'])
  })

  test('a parent with more children than the page says so instead of a total', async () => {
    const { base } = await linked({ kind: 'all' })
    const root = linear.issues[0]

    for (let i = 0; i < 41; i++) add(`child ${i}`, { parentId: root.id })
    const list = await as({ userId: ana })('GET', base)
    const row = list.body.issues.find((each: any) => each.id === root.id)

    expect(row.subIssues).toEqual({ done: null, total: null, more: true })
  })

  test('ancestors run nearest last and stop at the first one outside', async () => {
    const { base } = await linked({ kind: 'team', id: linear.red })
    const top = add('top')
    const out = add('out', { teamId: linear.blue, parentId: top.id })
    const middle = add('middle', { parentId: out.id })
    const near = add('near', { parentId: middle.id })
    const leaf = add('leaf', { parentId: near.id })
    const detail = await as({ userId: ana })('GET', `${base}/${leaf.id}`)

    expect(detail.body.ancestors.map((each: any) => each.title)).toEqual(['middle', 'near'])
    expect(detail.body.parent.title).toBe('near')
    expect(detail.body.issue.parentId).toBe(near.id)
    const cut = await as({ userId: ana })('GET', `${base}/${middle.id}`)

    expect([cut.body.issue.parentId, cut.body.ancestors]).toEqual([null, []])
  })

  test('an issue moves only under one that is inside and not below it', async () => {
    const { base } = await linked({ kind: 'team', id: linear.red })
    const call = as({ userId: ana })
    const chain = [add('level 0')]

    for (let i = 1; i < 25; i++) chain.push(add(`level ${i}`, { parentId: chain[i - 1]!.id }))
    const [root, deepest] = [chain[0]!, chain.at(-1)!]
    const free = linear.issues[1]
    const move = (id: string, parentId: string | null) =>
      call('PATCH', `${base}/${id}`, { parentId })

    expect((await move(root.id, root.id)).status).toBe(400)
    expect((await move(root.id, deepest.id)).status).toBe(400)
    expect((await move(root.id, linear.issues[2].id)).status).toBe(404)
    expect(root.parentId).toBeUndefined()
    const moved = await call('PATCH', `${base}/${free.id}`, {
      parentId: deepest.id,
      subIssueSortOrder: 5,
    })

    expect(moved.body.issue).toMatchObject({ parentId: deepest.id, subIssueSortOrder: 5 })
    expect((await move(free.id, null)).body.issue.parentId).toBeNull()
    const made = await call('POST', base, { id: randomUUID(), title: 'sub', parentId: root.id })

    expect(made.body.issue.parentId).toBe(root.id)
    linear.faults.refuseParent = {
      errors: [{ extensions: { userPresentableMessage: 'Too many levels of sub-issues' } }],
    }
    const no = await move(free.id, root.id)

    expect(no.status).toBe(422)
    expect(JSON.stringify(no.body)).toContain('linear_refused')
  })

  test('a chain too long to prove is refused', async () => {
    const { base } = await linked({ kind: 'all' })
    const chain = [add('level 0')]

    for (let i = 1; i < 120; i++) chain.push(add(`level ${i}`, { parentId: chain[i - 1]!.id }))
    const res = await as({ userId: ana })('PATCH', `${base}/${linear.issues[1].id}`, {
      parentId: chain.at(-1)!.id,
    })

    expect(res.status).toBe(400)
  })

  test('replies, edits and reactions stay on the issue and on what is one’s own', async () => {
    const { base } = await linked({ kind: 'all' })
    const [one, two] = [linear.issues[0], linear.issues[1]]

    await addKey(bia, [linear.red])
    const [anas, bias] = [as({ userId: ana }), as({ userId: bia })]
    const comments = `${base}/${one.id}/comments`
    const id = randomUUID()
    const said = await anas('POST', comments, { id, body: 'hello' })

    expect(said.status).toBe(201)
    const elsewhere = `${base}/${two.id}/comments`
    const reply = { id: randomUUID(), body: 'yes', parentId: id }

    expect((await bias('POST', elsewhere, reply)).status).toBe(404)
    expect((await anas('PATCH', `${elsewhere}/${id}`, { body: 'x' })).status).toBe(404)
    expect((await bias('POST', comments, reply)).body.comment.parent).toEqual({ id })
    expect((await bias('PATCH', `${comments}/${id}`, { body: 'x' })).status).toBe(403)
    const edited = await anas('PATCH', `${comments}/${id}`, { body: 'edited' })

    expect(edited.body.comment.body).toBe('edited')
    const reaction = { id: randomUUID(), emoji: '+1' }
    const react = () => anas('POST', `${comments}/${id}/reactions`, reaction)

    linear.faults.dropAnswerOnce = true
    expect([(await react()).status, (await react()).status]).toEqual([201, 201])
    expect(linear.comments.get(id)!.reactions).toHaveLength(1)
    const remove = `${comments}/${id}/reactions/${reaction.id}`

    expect((await bias('DELETE', remove)).status).toBe(403)
    const detail = await bias('GET', `${base}/${one.id}`)

    expect(detail.body.comments.nodes[0].reactions).toEqual([
      { id: reaction.id, emoji: '+1', user: expect.objectContaining({ name: 'Person' }) },
    ])
    expect([(await anas('DELETE', remove)).status, (await anas('DELETE', remove)).status]).toEqual([
      204, 204,
    ])
    expect(linear.comments.get(id)!.reactions).toHaveLength(0)
    expect((await anas('GET', `${base}/meta`)).body.viewer).toMatchObject({ name: 'Person' })
  })

  test('the team workspace does none of these writes', async () => {
    const { base } = await linked({ kind: 'all' })
    const issue = linear.issues[0]
    const [commentId, id] = [randomUUID(), randomUUID()]
    const comment = `${base}/${issue.id}/comments/${commentId}`

    await addTeamWorkspace([linear.red])
    const before = linear.calls.length

    for (const [method, path, body] of [
      ['PATCH', `${base}/${issue.id}`, { parentId: null }],
      ['POST', `${base}/${issue.id}/comments`, { id, body: 'x', parentId: commentId }],
      ['PATCH', comment, { body: 'x' }],
      ['POST', `${comment}/reactions`, { id, emoji: '+1' }],
      ['DELETE', `${comment}/reactions/${id}`, undefined],
    ] as const) {
      const res = await as({ userId: caio })(method, path, body)

      expect([method, res.status]).toEqual([method, 403])
      expect(JSON.stringify(res.body)).toContain('linear_own_account_required')
    }
    expect(linear.calls).toHaveLength(before)
  })
})
