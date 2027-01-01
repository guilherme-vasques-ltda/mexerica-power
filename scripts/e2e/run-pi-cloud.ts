// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-cloud.ts [jobs]`. Work sent to the cloud,
// from the message to its file in the chat and its computer asleep: the real server, host and packaged
// Pi. Only the model and the machines' provider are simulated, and the ten idle minutes are skipped.
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { boat, halt, KEY, serveBoat } from './boat-machines.ts'
import { mongo } from './database.ts'
import { GATEWAY_URL } from './mexerica-ai-steps.ts'
import { artifacts, freePorts, until } from './processes.ts'
import { agentOn, grantMexericaAi, pass, prove } from './run-pi-common.ts'
import { startStack } from './stack.ts'

import type { Json } from './run-pi-common.ts'

const JOBS = Number(process.argv[2] ?? 20)
const PUSH = resolve(
  import.meta.dirname,
  '../../apps/backend/src/lib/agent/builtin-skills/skills/file-transfer/scripts/transfer-push.sh',
)

await prove(async () => {
  const [sweepPort] = await freePorts(1)
  const env: Record<string, string> = {
    MEXERICA_AI_GATEWAY: 'true',
    MEXERICA_AI_GATEWAY_URL: GATEWAY_URL,
    MEXERICA_AI_GATEWAY_TOKEN: 'e2e-gateway-token',
    MEXERICA_AI_GATEWAY_ROUTES: 'mexerica-e2e=openrouter/e2e',
    MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK: '0:0',
    MEXERICA_E2E_AI_LOG: join(artifacts, 'mexerica-ai.jsonl'),
    MEXERICA_E2E_BOAT_URL: await serveBoat(),
    MEXERICA_E2E_SWEEP_PORT: String(sweepPort),
  }
  const stack = await startStack({
    boxes: true,
    backendStub: { preload: resolve(import.meta.dirname, 'boat-stub.ts'), env },
  })
  const as = client(stack.apiUrl, stack.token)
  const { teamId } = stack

  console.log(`Artifacts: ${artifacts}`)
  grantMexericaAi(stack, stack.email)
  const sweep = async (ahead = 0) => {
    const swept = await fetch(`http://127.0.0.1:${String(sweepPort)}/?ahead=${String(ahead)}`)

    must(swept.ok, 'the sweep to run')
  }
  const post = (token: string, body: Json) =>
    fetch(`${stack.apiUrl}/agent/chat`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const message = (text: string) => [
    { id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] },
  ]
  const refusal = async (token: string, body: Json) => {
    const answer = await post(token, body)
    const text = await answer.text()

    must(answer.status >= 400, `a refusal, got ${String(answer.status)}`)

    return { status: answer.status, text }
  }

  const off = await refusal(stack.token, {
    id: randomUUID(),
    teamId,
    place: 'cloud',
    messages: message('Oi'),
  })

  must(off.text.includes('"off"'), `the reason to be off, got ${off.text}`)
  must(boat.calls.length === 0, 'the provider not to be asked')
  pass('switched off, the send is refused and the provider is never called')

  Object.assign(env, {
    MEXERICA_CLOUD_WORK: 'true',
    MEXERICA_BOAT_API_KEY: KEY,
    MEXERICA_CLOUD_WORK_SERVER_ID: 'e2e',
    MEXERICA_CLOUD_WORK_MICROS_PER_HOUR: '1000',
    MEXERICA_CLOUD_WORK_DAILY_MICROS: '1000000000',
    MEXERICA_CLOUD_WORK_TEAM_HOURS: `${teamId}=500`,
  })
  await stack.restartBackend()

  const machineOf = (workId: string) =>
    mongo(
      stack,
      `return db.collection('mexerica_cloud_machines').findOne({ workId: args })`,
      workId,
    ) as Json | null
  const state = (machineId: string) => boat.server.machineState(machineId)
  /** What the person gets from the card the Agent published in the chat. */
  const download = async (sessionId: string, name: string) => {
    const transfers = `/teams/${teamId}/file-transfers`
    const listed = await as('GET', `/agent-sessions/${sessionId}${transfers}/downloads`)
    const group = ((listed.body as Json).groups as Json[]).find((one) =>
      (one.files as Json[]).some((file) => file.fileName === name),
    )

    must(Boolean(group), `${name} among the downloads of the chat, got ${listed.text}`)
    const ready = await as('GET', `${transfers}/${String(group!.groupId)}/download`)

    must(ready.status === 200, `the download to be offered, got ${ready.text}`)

    return (await fetch(String((ready.body as Json).files[0].downloadUrl))).text()
  }
  let finished = 0
  let kept: { sessionId: string; runtimeId: string; file: string } | undefined

  for (let job = 0; job < JOBS; job += 1) {
    const sessionId = randomUUID()
    const agent = await agentOn(stack, '', { id: sessionId })
    const file = `result-${String(job)}.txt`
    const kind = (['plain', 'dropped', 'no hours', 'forgotten'] as const)[job % 4]!
    const write = { tool: 'write', args: { path: file, content: `work-${String(job)}\n` } }
    const publish = { tool: 'bash', args: { command: `bash ${PUSH} ${teamId} ${file}` } }
    const more = { place: 'cloud', permissionMode: 'bypass' }

    if (kind === 'plain') await agent.turn('Work', [write, publish], { more })
    else await agent.turn('Begin', [write], { more })
    const { machineId, _id: cloudMachineId } = machineOf(sessionId)!

    must(state(machineId) === 'running', 'its computer to be on')
    if (kind === 'dropped') {
      // In the middle of a turn the machine dies, its disk as it was, or the server restarts.
      await agent.send(`Long E2E_STEPS[{"text":"late","delayMs":20000}]E2E_END`)
      await new Promise((done) => setTimeout(done, 3_000))
      if (job % 8 === 1) {
        halt(machineId)
        boat.sandboxes.get(machineId)!.state = 'archived'
        await sweep()
      } else await stack.restartBackend()
      await agent.idle(3 * 60_000)
    } else if (kind === 'no hours') {
      // The month's hours end in the middle of the work, and come back.
      mongo(
        stack,
        `await db.collection('mexerica_cloud_work_spans').insertOne({ _id: 'used', cloudMachineId: 'used', userId: 'x', teamId: args, microsPerHour: 1, from: new Date(Date.now() - 1000), until: new Date(), to: new Date(Date.now() + 500 * 3600000) })`,
        teamId,
      )
      await sweep(29)
      must(state(machineId) === 'paused', 'a computer with no hours left to stop')
      const refused = await refusal(stack.token, {
        id: randomUUID(),
        teamId,
        place: 'cloud',
        messages: message('Oi'),
      })

      must(refused.text.includes('"no_hours"'), `the reason to be no_hours, got ${refused.text}`)
      mongo(stack, `await db.collection('mexerica_cloud_work_spans').deleteOne({ _id: 'used' })`)
    } else if (kind === 'forgotten') {
      // Nothing here counts it any more, as after a server lost its record.
      mongo(
        stack,
        `await db.collection('mexerica_cloud_work_spans').deleteMany({ cloudMachineId: args })`,
        cloudMachineId,
      )
      await sweep()
      must(state(machineId) === 'paused', 'a forgotten computer to be stopped')
    }
    // Brought back by the next message, on the same disk.
    if (kind !== 'plain') {
      await agent.turn('Finish', [
        { tool: 'bash', args: { command: `grep work-${String(job)} ${file}` } },
        publish,
      ])
      must(machineOf(sessionId)?.machineId === machineId, 'the same computer to come back')
    }
    must(
      (await download(sessionId, file)) === `work-${String(job)}\n`,
      'the file to reach the person',
    )
    await sweep(11)
    must(state(machineId) === 'paused', 'its computer to sleep once idle')
    must(
      (await download(sessionId, file)) === `work-${String(job)}\n`,
      'the file to be there, asleep',
    )
    finished += 1
    pass(`job ${String(finished)} of ${String(JOBS)} (${kind})`)
    kept = { sessionId, runtimeId: String((await agent.read()).runtimeId), file }
  }

  const { sessionId, runtimeId, file } = kept!
  const opened = await as(
    'GET',
    `/teams/${teamId}/agent-runtimes/${runtimeId}/files/content?sessionId=${sessionId}&path=${file}`,
  )

  must(
    opened.status === 200 &&
      opened.text.includes(Buffer.from(`work-${String(JOBS - 1)}\n`).toString('base64')),
    `the file to open, got ${opened.text}`,
  )
  // The server may still be taking note that it is on, and looks again each minute.
  await until('its computer to sleep again', async () => {
    await sweep(11)

    return state(machineOf(sessionId)!.machineId) === 'paused'
  })
  pass('a file only named in the chat opens with its computer asleep, which then sleeps again')

  // Another team, with cloud hours of its own.
  const email = `e2e-other-${String(Date.now())}@example.com`
  const anonymous = client(stack.apiUrl, '')

  await anonymous('POST', '/auth/email/request-code', { email })
  await until('the other sign-in code', async () => stack.signInCode(email))
  const { token } = (
    await anonymous('POST', '/auth/email/verify-code', { email, code: stack.signInCode(email) })
  ).body as { token: string }
  const other = client(stack.apiUrl, token)
  const otherTeam = ((await other('POST', '/teams', { name: 'Other' })).body as Json).team
    .id as string

  grantMexericaAi(stack, email)
  env.MEXERICA_CLOUD_WORK_TEAM_HOURS = `${teamId}=500,${otherTeam}=500`
  await stack.restartBackend()
  const before = boat.starts()
  const listed = await other('GET', `/teams/${otherTeam}/agent-runtimes`)

  must(
    listed.status === 200 && !listed.text.includes(runtimeId),
    'another team not to see the computer',
  )
  for (const body of [
    { id: randomUUID(), teamId: otherTeam, runtimeId, messages: message('Oi') },
    { id: sessionId, teamId: otherTeam, messages: message('Oi') },
    { id: sessionId, teamId: otherTeam, place: 'cloud', messages: message('Oi') },
    { id: sessionId, teamId, messages: message('Oi') },
  ]) {
    const { status, text } = await refusal(token, body)

    console.log('REFUSED', status, text.slice(0, 140))
  }
  const files = await other(
    'GET',
    `/teams/${otherTeam}/agent-runtimes/${runtimeId}/files/content?sessionId=${sessionId}&path=${file}`,
  )

  must(files.status >= 400, 'another team not to read its files')
  must(boat.starts() === before, 'nothing of the other team’s to start it')
  const theirs = await agentOn(stack, '', { id: randomUUID(), token })
  const sent = await post(token, {
    id: theirs.sessionId,
    teamId: otherTeam,
    place: 'cloud',
    permissionMode: 'bypass',
    messages: message('Oi'),
  })

  must(sent.status === 200, `the other team’s own work to be taken, got ${await sent.text()}`)
  await until('a computer of its own', async () => machineOf(theirs.sessionId)?.machineId, 120_000)
  must(
    machineOf(theirs.sessionId)!.machineId !== machineOf(sessionId)!.machineId,
    'each team to have its own computer',
  )
  pass('another team sees, reads and starts nothing of this one, and gets a computer of its own')
  pass(`${String(finished)} of ${String(JOBS)} jobs from message to file, each asleep at the end`)
})
