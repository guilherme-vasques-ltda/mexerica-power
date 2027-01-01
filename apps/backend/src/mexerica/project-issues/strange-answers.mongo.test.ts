// Linear answering in ways the app does not expect: nothing is written elsewhere, and nothing is
// taken as done.
import { describe, expect, test } from 'bun:test'

import { ana, issueHarness } from './tests/project-issues.harness.fixture'
import { MUTATIONS, syncHarness } from './sync.harness.fixture'

const h = issueHarness()
const s = syncHarness(h)

async function setup() {
  const linked = await h.linked({ kind: 'team', id: h.linear().red })
  const sessionId = await s.addTask(linked.project._id, ana)

  return { ...linked, sessionId, call: h.as({ userId: ana }) }
}

const STRANGE = {
  'not JSON': '<html>Maintenance</html>',
  'no data': '{}',
  'empty data': '{"data":{}}',
  'nothing where a list goes': (org: string) =>
    JSON.stringify({
      data: { organization: { id: org }, viewer: null, issues: null, teams: null },
    }),
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('when Linear answers something else', () => {
  for (const [name, answer] of Object.entries(STRANGE)) {
    test(`${name}: an error on screen, nothing written elsewhere, and the Task tried again`, async () => {
      const { base, call, sessionId } = await setup()
      const { red, org, issues } = h.linear()

      h.linear().faults.strange = typeof answer === 'string' ? answer : answer(org)
      const answers = {
        list: await call('GET', base),
        meta: await call('GET', `${base}/meta`),
        create: await call('POST', base, { id: crypto.randomUUID(), teamId: red, title: 'New' }),
        update: await call('PATCH', `${base}/${issues[1].id}`, { title: 'Other' }),
      }

      for (const [route, { status, body }] of Object.entries(answers)) {
        expect([route, status >= 400]).toEqual([route, true])
        expect(body.error.message).toBeString()
      }
      // Only an answer that names the organization can say that the account does not see the team.
      expect((await call('GET', `${base}/link`)).body.access).toBe(
        name === 'nothing where a list goes' ? 'none' : 'unavailable',
      )
      await s.sweep()
      // Nothing but the new issue, in the team of the link and nowhere else, was even asked for.
      for (const { operation, variables } of h.linear().calls)
        if (MUTATIONS.has(operation))
          expect([operation, variables.input]).toMatchObject([
            'ProjectIssuesCreate',
            { teamId: red },
          ])
      h.linear().faults.strange = null
      await s.tick()
      expect(s.made()!.stateId).toBe('st-doing')
      expect((await s.ledger(sessionId))!.attempts).toBe(0)
      expect(h.linear().issues.filter((each) => each.title === 'Fix the checkout')).toHaveLength(1)
    })
  }

  test('a change Linear says it did not make is an error, and is tried again', async () => {
    const { base, call, sessionId } = await setup()

    await s.sweep()
    const issue = s.made()!

    issue.stateId = 'st-todo'
    const other = await s.addTask((await s.ledger(sessionId))!.projectId, ana)

    h.linear().faults.notMade = true
    const edit = await call('PATCH', `${base}/${issue.id}`, { title: 'Other' })

    expect(edit.status).toBeGreaterThanOrEqual(500)
    expect(edit.body.error.code).toBe('linear_failed')
    await s.sweep()
    expect(await s.ledger(other)).toMatchObject({
      attempts: 1,
      lastError: 'linear_failed',
      issueId: null,
      facts: [],
    })
    h.linear().faults.notMade = false
    await s.tick()
    expect(await s.ledger(other)).toMatchObject({ attempts: 0, facts: [{ key: 'started' }] })
  })

  test('a move Linear did not make is not recorded as sent', async () => {
    const { project } = await setup()
    const issue = h.linear().issues[1]
    const moved = await s.addTask(project._id, ana, {
      linkedResources: [
        {
          id: 'linear',
          key: `linear/${h.linear().org}/${issue.id}`,
          provider: 'linear',
          integrationId: h.linear().org,
          resourceId: issue.id,
          title: 'X-1',
          url: 'https://linear.app/sample/issue/X-1',
          state: 'unstarted',
          linkedAt: new Date().toISOString(),
        },
      ],
    })

    h.linear().faults.notMade = true
    await s.sweep()
    expect(await s.ledger(moved)).toMatchObject({ facts: [], lastError: 'linear_failed' })
    h.linear().faults.notMade = false
    await s.tick()
    expect(issue.stateId).toBe('st-doing')
  })
})
