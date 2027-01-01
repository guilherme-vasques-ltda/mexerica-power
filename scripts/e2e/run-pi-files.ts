// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-files.ts`. A PDF and a video sent to an
// Agent on Pi by AIs connected with a key, through the real server; only the services are stand-ins.
// Needs ffmpeg, here and for Pi. RUNTIME_DIR is as in run-pi.ts.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { bundleWith, connectGoogle, pdf, received, startGoogle } from './pi-google.ts'
import { artifacts, stopAll, until } from './processes.ts'
import { startSecondComputer } from './second-computer.ts'
import { startStack } from './stack.ts'

type Json = Record<string, any>

function clip() {
  const file = join(artifacts, 'clip.mp4')

  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=d=2:s=320x240',
    '-pix_fmt',
    'yuv420p',
    file,
  ])

  return readFileSync(file)
}

let failed = false

try {
  console.log(`Artifacts: ${artifacts}`)
  const google = await startGoogle()
  const stack = await startStack()
  const as = client(stack.apiUrl, stack.token)
  const { teamId } = stack
  const userId = mongo(
    stack,
    `return (await db.collection('users').findOne({ email: args }))._id.toHexString()`,
    stack.email,
  ) as string
  let declare!: ReturnType<typeof connectGoogle>
  const computer = await startSecondComputer(stack, 'E2E Pi files computer', {
    runtimeDir: bundleWith(google),
    prepare: (_home, agentHome) => {
      declare = connectGoogle(join(agentHome, 'users', userId), teamId)
    },
  })
  const pi = async () =>
    (((await as('GET', `/teams/${teamId}/agent-runtimes`)).body as Json).runtimes as Json[]).find(
      (r) => r.provider === 'pi' && String(r.id).includes(computer.deviceId) && r.local?.online,
    )

  await until('Pi to be ready with the key', pi, 2 * 60_000)
  const made = await as('POST', `/agent/bots?teamId=${teamId}`, {
    title: 'Pi files Agent',
    runtimeId: (await pi())!.id,
  })

  must(made.status === 201, `the Agent to be made, got ${made.text}`)
  const botId = (made.body as Json).sessionId as string
  const conversation = async () =>
    (await as('GET', `/agent/conversations/${botId}?teamId=${teamId}`)).body as Json
  const upload = async (fileName: string, contentType: string, bytes: Buffer) => {
    const transfers = `/teams/${teamId}/file-transfers`
    const created = await as('POST', transfers, {
      direction: 'upload',
      files: [{ fileName, size: bytes.length, contentType }],
    })

    must(created.status === 201, `the upload to be created, got ${created.text}`)
    const { groupId, files } = created.body as { groupId: string; files: { uploadUrl: string }[] }
    const put = await fetch(files[0]!.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': contentType },
      body: new Uint8Array(bytes),
    })

    must(put.ok, 'the file to upload')
    const done = await as('POST', `${transfers}/${groupId}/finalize`)

    must(done.status === 200, `the upload to finish, got ${done.text}`)

    return {
      type: 'transfer-upload',
      groupId,
      status: 'ready',
      files: [{ fileName, status: 'ready' }],
    }
  }
  const send = async (text: string, file: Json) => {
    const response = await fetch(`${stack.apiUrl}/agent/chat`, {
      method: 'POST',
      headers: { authorization: `Bearer ${stack.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        id: botId,
        teamId,
        messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }, file] }],
      }),
    })

    must(response.status === 200, `the message to be taken, got ${String(response.status)}`)
    await response.body?.cancel()
  }
  const waiting = async () =>
    ((await conversation()).approvalCards as Json[] | undefined)?.find(
      (card) => card.status === 'waiting',
    )
  const asked = async () => {
    await until('the card that asks before a file goes', waiting, 90_000)

    return (await waiting())!
  }
  const decide = async (decision: string) => {
    const card = await asked()
    const decided = await as(
      'POST',
      `/agent/conversations/${botId}/tool-approvals/${String(card.toolCallId)}?teamId=${teamId}`,
      { waitId: card.waitId, resolutionId: randomUUID(), decision },
    )

    must(decided.status === 200, `the decision to be taken, got ${decided.text}`)
  }
  /** The request the next answer came from, once the turn is over. */
  const answered = async (before: number) => {
    await until('the request', async () => received.length > before, 90_000)
    await until(
      'the turn to end',
      async () => (await conversation()).runtimeState?.state !== 'active',
      60_000,
    )

    return received.slice(before).join('\n')
  }
  const [document, video] = [pdf.toString('base64'), clip()]
  let before = received.length

  await send('No declaration', await upload('deal.pdf', 'application/pdf', pdf))
  let body = await answered(before)

  must(!body.includes(document), 'the PDF to stay without a declaration')
  must(body.includes('deal.pdf.txt'), 'the PDF’s text to stand in for it')
  console.log('PASS without the declaration Google gets no original')

  before = received.length
  await send('Still images', await upload('clip.mp4', 'video/mp4', video))
  await decide('allow')
  body = await answered(before)
  must(!body.includes(video.toString('base64')), 'the video to stay without a declaration')
  must(body.includes('"image/jpeg"'), 'still images of the video')
  console.log('PASS without the declaration a video goes as still images, once approved')

  declare('declared')
  before = received.length
  await send('Refuse it', await upload('deal.pdf', 'application/pdf', pdf))
  await asked()
  must(received.length === before, 'nothing to leave before the answer')
  await decide('reject')
  body = await answered(before)
  must(!body.includes(document), 'a refused PDF to stay')
  must(body.includes('did not approve'), 'the model to be told of the refusal')
  console.log('PASS the card shows in Full Access, and a refused PDF stays')

  before = received.length
  await send('Stop it', await upload('deal.pdf', 'application/pdf', pdf))
  await asked()
  const stopped = await as('POST', `/agent/conversations/${botId}/cancel-runtime?teamId=${teamId}`)

  must(stopped.status === 200, `Stop to be taken, got ${stopped.text}`)
  await until(
    'the turn to end',
    async () => (await conversation()).runtimeState?.state !== 'active',
    30_000,
  )
  await new Promise((done) => setTimeout(done, 3000))
  must(received.length === before, 'nothing to leave after Stop')
  console.log('PASS Stop on the card sends nothing')

  await send('Approve it', await upload('deal.pdf', 'application/pdf', pdf))
  await decide('allow')
  must((await answered(before)).includes(document), 'the approved PDF to go as it is')
  console.log('PASS an approved PDF goes as it is once declared')

  before = received.length
  await send('The whole video', await upload('clip.mp4', 'video/mp4', video))
  await decide('allow')
  body = await answered(before)
  must(body.includes(video.toString('base64')), 'the approved video to go as it is')
  console.log('PASS an approved video goes as it is once declared')

  declare('revoked')
  before = received.length
  await send('Taken back', await upload('deal.pdf', 'application/pdf', pdf))
  must(!(await answered(before)).includes(document), 'nothing whole after it is taken back')
  console.log('PASS a declaration taken back counts at once')
} catch (error) {
  failed = true
  console.error(error)
  console.error(`FAIL: logs are in ${artifacts}`)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
