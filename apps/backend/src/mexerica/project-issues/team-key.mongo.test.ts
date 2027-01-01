// A Linear key limited to one team, as Linear lets a person make: the app reaches that team only,
// also when the project is linked to everything.
import { describe, expect, test } from 'bun:test'

import { ana, issueHarness } from './tests/project-issues.harness.fixture'

const h = issueHarness()

async function linkedWith(scope: Record<string, string>) {
  const project = await h.addProject()
  const key = await h.addKey(ana, [h.linear().red])
  const call = h.as({ userId: ana })
  const base = `/${project._id}/issues`
  const put = await call('PUT', `${base}/link`, { accountId: key.id, scope })

  return { base, call, key, put }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a key limited to one Linear team', () => {
  test('offers only that team to link, and refuses another', async () => {
    const { base, call, key, put } = await linkedWith({ kind: 'team', id: h.linear().blue })

    expect(put.status).toBe(404)
    const { teams } = (await call('GET', `${base}/options?accountId=${key.id}`)).body

    expect(teams.nodes.map((each: { id: string }) => each.id)).toEqual([h.linear().red])
  })

  test('everything means everything in that team', async () => {
    const { base, call, put } = await linkedWith({ kind: 'all' })
    const { red, blue, issues } = h.linear()
    const secret = issues[2]

    expect(put.status).toBe(200)
    const list = await call('GET', base)

    expect(list.body.issues.map((each: { title: string }) => each.title)).toEqual([
      'red launch',
      'red only',
    ])
    expect(JSON.stringify(list.body)).not.toContain(blue)
    const meta = await call('GET', `${base}/meta`)

    expect(meta.body.teams.map((each: { id: string }) => each.id)).toEqual([red])
    expect((await call('GET', `${base}/${secret.id}`)).status).toBe(404)
    expect((await call('PATCH', `${base}/${secret.id}`, { title: 'changed' })).status).toBe(404)
    expect(secret.title).toBe('blue secret')
  })

  test('a project shared with a team out of reach still opens', async () => {
    const { red, blue, launch } = h.linear()

    h.linear().launchTeams.push(blue)
    const { base, call, put } = await linkedWith({ kind: 'project', id: launch })

    expect(put.status).toBe(200)
    const meta = await call('GET', `${base}/meta`)

    expect(meta.status).toBe(200)
    expect(meta.body.teams.map((each: { id: string }) => each.id)).toEqual([red])
  })
})
