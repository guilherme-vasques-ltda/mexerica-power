// A Task linked to a pull request wakes once when CI for the head settles, not once per
// check suite (#4748), on a real backend, Redis queue and OpenAB runtime. GitHub is a stub.
// Once its runtime is gone, the next event unlinks the PR instead of failing every time.
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { backendLines, backendLog } from './backend-log.ts'
import { startGithubAppStack } from './github-app-stack.ts'
import { artifacts, freePorts, stopAll, until } from './processes.ts'

const SECRET = randomUUID()
let head = 'c'.repeat(40)
const run = (id: number, name: string, status: string) => ({
  id,
  name,
  status,
  conclusion: status === 'completed' ? 'success' : null,
})
let checkRuns = [run(1, 'Backend', 'completed'), run(2, 'Desktop', 'in_progress')]
let failed = false

const check = (label: string, ok: boolean) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`)
  if (!ok) failed = true
}

const [githubPort] = await freePorts(1)
const github = Bun.serve({
  port: githubPort,
  hostname: '127.0.0.1',
  fetch: (request) => {
    const path = new URL(request.url).pathname

    console.log(`GitHub stub: ${request.method} ${path}`)

    if (path.endsWith('/access_tokens'))
      return Response.json({ token: 'e2e-token', expires_at: '2099-01-01T00:00:00Z' })
    if (path === '/repos/acme/app/pulls/7')
      return Response.json({ state: 'open', mergeable_state: 'clean', head: { sha: head } })
    if (path.endsWith('/check-runs')) return Response.json({ check_runs: checkRuns })
    if (path.endsWith('/status'))
      return Response.json({ state: 'pending', total_count: 0, statuses: [] })
    if (path.endsWith('/reviews')) return Response.json([])

    return Response.json({ message: 'Not Found' }, { status: 404 })
  },
})

try {
  console.log(`Artifacts: ${artifacts}`)
  const { mongo, db, id, deliver } = await startGithubAppStack(githubPort, SECRET)

  // The PR is linked through an installation the Task may use, as bind_session_resource leaves it.
  await db.collection('agent_conversations').updateOne(
    { sessionId: id },
    {
      $set: {
        'credentialAccess.githubInstallationIds': ['77'],
        linkedResources: [
          {
            id: 'pr',
            key: 'github/77/34/7',
            provider: 'github',
            integrationId: '77',
            repository: 'acme/app',
            number: 7,
            title: 'A change',
            url: 'https://github.com/acme/app/pull/7',
            state: 'open',
          },
        ],
      },
    },
  )
  const suiteDone = () =>
    deliver('check_suite', {
      action: 'completed',
      sender: { type: 'Bot', login: 'github-actions[bot]' },
      check_suite: {
        status: 'completed',
        conclusion: 'success',
        head_sha: head,
        pull_requests: [{ number: 7 }],
      },
    })
  const wakes = async () =>
    (await db.collection('agent_messages').find({ sessionId: id, role: 'user' }).toArray())
      .map((message) => JSON.stringify(message))
      .filter((message) => message.includes('GitHub '))

  // The Backend workflow's suite finishes while Desktop is still running, then Desktop's and
  // a third workflow's suites finish on the settled head.
  await suiteDone()
  checkRuns = [run(1, 'Backend', 'completed'), run(2, 'Desktop', 'completed')]
  await suiteDone()
  await suiteDone()
  await until('the Task to be woken', async () => (await wakes()).length > 0)
  // Room for any further wake the queue still holds to arrive.
  await Bun.sleep(15_000)
  const woken = await wakes()

  console.log(`Wakes: ${String(woken.length)}`)
  check('three finished suites woke the Task once', woken.length === 1)
  check(
    'the wake says CI for the head passed',
    woken[0]?.includes('GitHub CI finished on ccccccc: passed.') ?? false,
  )

  // The Task's computer is gone; a push then settles CI on a new head.
  const conversation = await db.collection('agent_conversations').findOne({ sessionId: id })

  await db
    .collection('agent_conversations')
    .updateOne(
      { sessionId: id },
      { $set: { runtimeId: `local_${String(conversation?.userId)}_gone-computer` } },
    )
  const from = backendLines()

  // A new push runs new check runs: a wake is named by the runs it settles on.
  head = 'd'.repeat(40)
  checkRuns = [run(3, 'Backend', 'completed'), run(4, 'Desktop', 'completed')]
  await suiteDone()
  const linked = async () =>
    (await db.collection('agent_conversations').findOne({ sessionId: id }))?.linkedResources

  await until('the PR to be unlinked', async () => (await linked())?.length === 0)
  await until('the unlink to be logged', async () =>
    backendLog(from).join('\n').includes('"event":"agent.resource.unlinked_runtime_gone"'),
  )
  const log = backendLog(from).join('\n')

  check('a gone runtime unlinks the PR', (await linked())?.length === 0)
  check('and says so at warn', log.includes('"event":"agent.resource.unlinked_runtime_gone"'))
  check('without a failed job', !log.includes('agent.trigger_scheduler.job_failed'))
  await mongo.close()
} catch (error) {
  console.error(error)
  failed = true
} finally {
  await github.stop(true)
  await stopAll()
}
if (!failed) {
  const reviewArtifacts = join(artifacts, 'sleep-review')

  mkdirSync(reviewArtifacts, { recursive: true })
  const review = Bun.spawn([process.execPath, join(import.meta.dirname, 'run-sleep-review.ts')], {
    env: { ...process.env, E2E_ARTIFACTS: reviewArtifacts },
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
  })

  failed = (await review.exited) !== 0
}
process.exit(failed ? 1 : 0)
