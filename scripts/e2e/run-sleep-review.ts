// A signed GitHub webhook, real backend, Redis, MongoDB and Box host.
// GitHub, instabox and the AI provider are deterministic stubs.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { backendLog } from './backend-log.ts'
import { client, must } from './binding-access-scenarios.ts'
import { awaitBox } from './box-host.ts'
import { startDesktop } from './desktop.ts'
import { startGithubAppStack } from './github-app-stack.ts'
import { instaboxLifecycle, instaboxMachines } from './instabox-stub.ts'
import { GATEWAY_URL } from './mexerica-ai-steps.ts'
import { artifacts, freePorts, stopAll, until } from './processes.ts'
import { signInScenarios } from './sign-in-scenarios.ts'

import type { Stack } from './stack.ts'

const secret = randomUUID()
const head = 'a'.repeat(40)
const title = 'Handle empty invoice rows'
const aiLog = join(artifacts, 'sleep-review-ai.jsonl')
const summary = 'The invoice formatter now handles empty rows.'
const [port] = await freePorts(1)
const comments: { id: number; body: string; user: { login: string; type: string } }[] = []
const pull = { number: 7, title, state: 'open', head: { sha: head }, labels: [{ name: 'bot:qa' }] }
const sender = { id: 42, login: 'reviewer', type: 'User' }

const github = Bun.serve({
  port,
  hostname: '127.0.0.1',
  async fetch(request) {
    const { pathname } = new URL(request.url)

    if (pathname.endsWith('/access_tokens'))
      return Response.json({ token: 'e2e-token', expires_at: '2099-01-01T00:00:00Z' })
    if (pathname.endsWith('/collaborators/reviewer/permission'))
      return Response.json({ permission: 'write' })
    if (pathname.endsWith('/pulls/7'))
      return Response.json({ ...pull, changed_files: 1, mergeable_state: 'clean' })
    if (pathname.endsWith('/pulls/7/files'))
      return Response.json([{ filename: 'src/invoice.ts', patch: '@@ -1 +1,2 @@\n+ return 0;' }])
    if (pathname.endsWith('/check-runs')) return Response.json({ check_runs: [] })
    if (pathname.endsWith('/status'))
      return Response.json({ state: 'pending', total_count: 0, statuses: [] })
    if (pathname.endsWith('/reviews')) return Response.json([])
    if (pathname.endsWith('/issues/7/comments')) {
      if (request.method === 'GET') return Response.json(comments)
      const { body } = (await request.json()) as { body: string }
      const comment = {
        id: comments.length + 1,
        body,
        user: { login: 'nuphos-e2e[bot]', type: 'Bot' },
      }

      comments.push(comment)

      return Response.json(comment, { status: 201 })
    }

    return Response.json({ message: 'Not Found' }, { status: 404 })
  },
})

async function captureReview(stack: Stack, link: string, file: string) {
  const override = process.env.ELECTRON_OVERRIDE_DIST_PATH
  const desktop = await startDesktop(stack.apiUrl, {
    env: override ? { ELECTRON_OVERRIDE_DIST_PATH: override } : {},
  })

  try {
    await desktop.page.evaluate(() => localStorage.setItem('nuphos.locale', 'en'))
    await desktop.page.reload()
    await signInScenarios[1].run(desktop.page, stack, desktop)
    await desktop.openDeepLink(link)
    await desktop.page.getByText(summary, { exact: true }).waitFor()
    await desktop.page.screenshot({ path: file })
    console.log('PASS the review is visible in the Desktop conversation')
  } finally {
    await desktop.close()
  }
}

async function run() {
  instaboxLifecycle.enabled = true
  let stopHost: (() => Promise<void>) | undefined
  const startBox = awaitBox((stop) => {
    stopHost = stop
  })
  const { stack, mongo, db, deliver } = await startGithubAppStack(
    port,
    secret,
    {
      MEXERICA_AI_GATEWAY: 'true',
      MEXERICA_AI_GATEWAY_URL: GATEWAY_URL,
      MEXERICA_AI_GATEWAY_TOKEN: 'e2e-gateway-token',
      MEXERICA_AI_GATEWAY_ROUTES: 'mexerica-e2e=openrouter/e2e',
      MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK: '0:0',
      E2E_SLEEP_REVIEW_AI_LOG: aiLog,
    },
    { boxes: true, preload: 'sleep-review-ai-stub.ts' },
  )

  try {
    const api = client(stack.apiUrl, stack.token)
    const { id: ownerId } = (await api('GET', '/auth/me')).body as { id: string }
    const runtimeId = await startBox(stack)
    const deviceId = runtimeId.split('_')[2]

    must(Boolean(deviceId) && Boolean(stopHost), 'the Box’s agent and host to be known')
    const devices = db.collection('agent_devices')
    const box = await devices.findOne({ deviceId })
    const machine = instaboxMachines.get(box?.box?.sandboxId as string)

    must(Boolean(machine) && Boolean(stopHost), 'the Box to be provisioned')
    await until('the Box to be provisioned', async () =>
      backendLog().some((line) => line.includes('agent.box.provisioned')),
    )
    await db
      .collection<{ _id: string; source: string; grantedAt: Date }>('mexerica_ai_access')
      .insertOne({
        _id: ownerId,
        source: 'e2e',
        grantedAt: new Date(),
      })
    await db.collection('personal_credentials').insertOne({
      userId: ownerId,
      provider: 'github',
      providerUserId: String(sender.id),
      login: sender.login,
    })
    const bot = await api('POST', `/agent/bots?teamId=${stack.teamId}`, {
      title: 'QA',
      agentRuntime: 'claude-code',
      runtimeId,
    })

    must(bot.status === 201, `the review Agent to be created, got ${bot.text}`)
    const paused = await api('POST', `/agent/devices/${deviceId}/box/pause?teamId=${stack.teamId}`)

    must(paused.status === 200, `the Box to be paused, got ${paused.text}`)
    await stopHost!()
    await until('the Box to disconnect', async () => {
      const { runtimes } = (await api('GET', `/teams/${stack.teamId}/agent-runtimes`)).body as {
        runtimes: { id: string; local?: { online?: boolean } }[]
      }

      return !runtimes.some((runtime) => runtime.id === runtimeId && runtime.local?.online)
    })
    const resumes = () => machine!.operations.filter(({ type }) => type === 'resume').length
    const commands = machine!.commands?.length ?? 0
    const rows = db.collection('mexerica_sleep_reviews')
    const reviewed = () => rows.findOne({ teamId: stack.teamId, state: 'done' })

    await deliver('pull_request', { action: 'opened', sender, pull_request: pull })
    await until('the review to finish', async () => reviewed())
    const row = await reviewed()
    const sessionId = String(row?.sessionId)
    const conversationPath = `/teams/${stack.teamId}/agent/${sessionId}`
    const messages = await db
      .collection('agent_messages')
      .find({ sessionId })
      .sort({ index: 1 })
      .toArray()
    const posted = comments.filter(({ body }) => body.includes('bot-dispatch:review-'))

    must(
      posted.length === 1 && posted[0].body.includes(summary.slice(0, -1)),
      'one review comment on the PR',
    )
    const reviewLink = /\]\((https?:\/\/[^)\s]+)\)/u.exec(posted[0].body)?.[1]

    must(
      Boolean(reviewLink && new URL(reviewLink).pathname === `/open${conversationPath}`),
      'the review comment to link to its conversation',
    )
    const landing = await fetch(new URL(new URL(reviewLink!).pathname, stack.apiUrl))
    const appLink = /href="(mexerica:[^"]+)"/u
      .exec(await landing.text())?.[1]
      ?.replaceAll('&amp;', '&')

    must(
      Boolean(
        landing.ok && appLink && new URL(appLink).searchParams.get('path') === conversationPath,
      ),
      'the landing page to open that conversation in the app',
    )
    must(
      messages.length === 2 &&
        messages[0].role === 'user' &&
        messages[1].role === 'assistant' &&
        JSON.stringify(messages[1].parts).includes(summary.slice(0, -1)),
      'one request and one review in the conversation',
    )
    must(
      resumes() === 0 && machine!.state === 'suspended' && machine!.commands?.length === commands,
      'zero Box resumes or commands for the review',
    )
    const firstCall = JSON.parse(readFileSync(aiLog, 'utf8')) as Record<string, unknown>

    must(
      !('tools' in firstCall) &&
        firstCall.stream === false &&
        (firstCall.provider as { zdr?: boolean } | undefined)?.zdr === true,
      'one stateless model call without tools, requesting zero retention',
    )
    const usage = await db
      .collection('mexerica_ai_gateway_usage')
      .find({ teamId: stack.teamId })
      .toArray()

    must(usage.length === 1 && usage[0].userId === ownerId, 'the Agent owner to spend one request')
    console.log(
      'PASS signed PR webhook: one review on GitHub, two chat messages, zero Box resumes or commands, one owner-paid call without tools',
    )

    await deliver('issue_comment', {
      action: 'created',
      sender,
      issue: { ...pull, pull_request: {} },
      comment: { id: 8, body: '@mexerica qa rode os testes' },
    })
    await until('the Box to be resumed', async () => resumes() === 1)
    must(
      Boolean(await rows.findOne({ teamId: stack.teamId, state: 'woke', reason: 'run' })),
      'the reason for waking to be stored',
    )
    const calls = readFileSync(aiLog, 'utf8').trim().split('\n')

    must(calls.length === 2, 'exactly one model call for each delivery')
    console.log('PASS “rode os testes” resumed the Box once and kept the reason')
    const shot = process.env.E2E_SLEEP_REVIEW_SCREENSHOT

    if (shot) await captureReview(stack, appLink!, shot)
  } finally {
    await mongo.close()
  }
}

try {
  console.log(`Artifacts: ${artifacts}`)
  await run()
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await github.stop(true)
  await stopAll()
}
