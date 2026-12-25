// A pull request opened with its session's sealed `Nuphos-Link` trailer is linked to that
// session (#6665), so failing CI wakes the agent that opened it. One from someone who cannot push,
// with a bare, replayed or foreign trailer, or from a fork, stays unlinked. Real backend, Redis queue and OpenAB runtime; GitHub is a stub.
import { randomUUID } from 'node:crypto'

import { sealTrailer } from '../../apps/backend/src/lib/agent/session-trailer.ts'

import { startGithubAppStack } from './github-app-stack.ts'
import { artifacts, freePorts, stopAll, until } from './processes.ts'

const SECRET = randomUUID()
const sha = 'e'.repeat(40)
let failed = false
const messages = new Map<string, string>()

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

    if (path.endsWith('/access_tokens'))
      return Response.json({ token: 'e2e-token', expires_at: '2099-01-01T00:00:00Z' })
    if (path.endsWith('/collaborators/pusher/permission'))
      return Response.json({ permission: 'write' })
    if (path.endsWith('/collaborators/stranger/permission'))
      return Response.json({ permission: 'read' })
    const commit = /\/commits\/([0-9a-f]{40})$/.exec(path)

    if (commit) return Response.json({ commit: { message: messages.get(commit[1] ?? '') ?? '' } })
    const pull = /^\/repos\/acme\/app\/pulls\/(\d+)$/.exec(path)

    if (pull)
      return Response.json({
        number: Number(pull[1]),
        title: 'A change',
        state: 'open',
        merged: false,
        head: { sha },
        base: { repo: { id: 34, full_name: 'acme/app' } },
      })
    if (path.endsWith('/check-runs'))
      return Response.json({
        check_runs: [{ id: 1, name: 'Backend', status: 'completed', conclusion: 'failure' }],
      })
    if (path.endsWith('/status'))
      return Response.json({ state: 'failure', total_count: 0, statuses: [] })
    if (path.endsWith('/reviews')) return Response.json([])

    return Response.json({ message: 'Not Found' }, { status: 404 })
  },
})

try {
  console.log(`Artifacts: ${artifacts}`)
  const {
    mongo,
    db,
    id,
    deliver: send,
  } = await startGithubAppStack(githubPort, SECRET, {
    NUPHOS_MIGRATE_RESOURCE_LINKS: 'true',
  })

  await db
    .collection('agent_conversations')
    .updateOne({ sessionId: id }, { $set: { 'credentialAccess.githubInstallationIds': ['77'] } })
  // The trailer the backend seals for a session, repository and branch.
  const signed = (session: string, branch: string) =>
    sealTrailer(SECRET, session, 'acme/app', branch)
  const opened = (number: number, login: string, branch: string, trailer: string, fork = false) => {
    const headSha = number.toString(16).padStart(40, '0')

    messages.set(headSha, `Change\n\n${trailer}`)

    return send('pull_request', {
      action: 'opened',
      sender: { type: 'User', login },
      pull_request: {
        number,
        head: { sha: headSha, ref: branch, repo: { full_name: fork ? 'fork/app' : 'acme/app' } },
      },
    })
  }
  const linked = async () =>
    (await db.collection('agent_resource_links').find({ sessionId: id }).toArray()).map(
      (row) => row.resource as { number: number },
    )
  const wakes = async () =>
    (await db.collection('agent_messages').find({ sessionId: id, role: 'user' }).toArray())
      .map((message) => JSON.stringify(message))
      .filter((message) => message.includes('GitHub CI finished'))

  // Everything that names the session without proof, or that cannot be trusted, links nothing.
  await opened(8, 'stranger', 'b8', signed(id, 'b8'))
  await opened(9, 'pusher', 'b9', `Nuphos-Link: ${id}`)
  await opened(10, 'pusher', 'b10', signed(id, 'another-branch'))
  await opened(11, 'pusher', 'b11', signed(randomUUID(), 'b11'))
  await opened(12, 'pusher', 'b12', signed(id, 'b12'), true)
  await Bun.sleep(5_000)
  check(
    'a stranger, a bare id, a replay, a foreign session and a fork link nothing',
    (await linked()).length === 0,
  )

  await opened(7, 'pusher', 'fix-ci', signed(id, 'fix-ci'))
  await until('the PR to be linked', async () => (await linked()).length > 0)
  check(
    'a PR whose head commit has the sealed session trailer is linked',
    (await linked())[0]?.number === 7,
  )
  check('and it is the only one', (await linked()).length === 1)

  await send('check_suite', {
    action: 'completed',
    sender: { type: 'Bot', login: 'github-actions[bot]' },
    check_suite: {
      status: 'completed',
      conclusion: 'failure',
      head_sha: sha,
      pull_requests: [{ number: 7 }],
    },
  })
  await until('the session to be woken', async () => (await wakes()).length > 0)
  check(
    'failing CI on the linked PR wakes the session',
    (await wakes())[0]?.includes('failed') ?? false,
  )
  await mongo.close()
} catch (error) {
  console.error(error)
  failed = true
} finally {
  await github.stop(true)
  await stopAll()
}
process.exit(failed ? 1 : 0)
