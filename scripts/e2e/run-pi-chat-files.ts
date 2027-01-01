// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-chat-files.ts`. A PDF posted in the chat
// of an Agent on Pi, as the app posts it: the chat is a channel, and a tool fetches the file.
import { join } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { bundleWith, connectGoogle, pdf, received, startGoogle } from './pi-google.ts'
import { artifacts, until } from './processes.ts'
import { agentOn, attach, pass, piOn, prove } from './run-pi-common.ts'
import { startSecondComputer } from './second-computer.ts'
import { startStack } from './stack.ts'

import type { Json } from './run-pi-common.ts'

/** What the model does: fetches the file of the last post as its wake tells it to, then says something. */
function fetchThenSay(body: string) {
  const turns = (JSON.parse(body) as Json).contents as { parts: Json[] }[]
  const last = turns.findLastIndex(({ parts }) => parts.some((p) => p.text?.includes('"getFiles"')))
  const wake = JSON.stringify(turns[last] ?? '').replaceAll('\\', '')
  const before = /"before": (\d+)/u.exec(wake)?.[1]
  const channelId = /channelId ([0-9a-f-]{36})/u.exec(wake)?.[1]
  const fetched = turns.slice(last + 1).some(({ parts }) => parts.some((p) => p.functionResponse))

  if (!before || !channelId || fetched) return { text: 'READ' }

  return {
    functionCall: {
      name: 'mcp__nuphos_tools__channel_read',
      args: { label: 'Get the file', channelId, before: Number(before), limit: 1 },
    },
  }
}

await prove(async () => {
  console.log(`Artifacts: ${artifacts}`)
  const google = await startGoogle(fetchThenSay)
  const stack = await startStack({ redis: true })
  const { teamId } = stack
  const as = client(stack.apiUrl, stack.token)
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

  await until('Pi to be ready with the key', () => piOn(stack, computer.deviceId), 2 * 60_000)
  const agent = await agentOn(stack, (await piOn(stack, computer.deviceId))!.id, { asks: false })
  const chat = String(((await as('POST', '/agent/channels', { teamId })).body as Json).sessionId)
  const joined = await as('POST', `/agent/conversations/${chat}/agents`, {
    teamId,
    sessionId: agent.sessionId,
  })

  must(joined.status < 300, `the Agent to join its chat, got ${joined.text}`)
  const post = async (text: string) => {
    const { groupId } = await attach(stack, 'deal.pdf', new Uint8Array(pdf), 'application/pdf')
    const sent = await as('POST', `/agent/conversations/${chat}/channel-messages`, {
      teamId,
      text,
      upload: String(groupId),
    })

    must(sent.status < 300, `the post to be taken, got ${sent.text}`)
  }
  const original = pdf.toString('base64')
  let before = received.length
  const sent = () => received.slice(before).join('\n')

  await post('Read this contract')
  await until('the text to stand in', async () => sent().includes('deal.pdf.txt'), 2 * 60_000)
  must(!sent().includes(original), 'the PDF to stay without a declaration')
  await agent.idle()
  pass('a PDF posted in the Agent’s chat is read as text where the original may not go')

  declare('declared')
  before = received.length
  await post('Refuse this one')
  await agent.decide('reject')
  await until('the model to be told', async () => sent().includes('did not approve'), 60_000)
  must(!sent().includes(original), 'a refused PDF to stay')
  await agent.idle()
  pass('one that may go waits for approval, and a refused one stays')

  before = received.length
  await post('Approve this one')
  await until('the card', agent.waiting, 90_000)
  must(!sent().includes(original), 'nothing to leave before the answer')
  await agent.decide('allow')
  await until('the PDF to go', async () => sent().includes(original), 60_000)
  await agent.idle()
  pass('an approved one goes as it is')
})
