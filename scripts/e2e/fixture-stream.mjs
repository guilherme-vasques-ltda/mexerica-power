// `E2E_STREAM:<wait>,<pieces>,<every>,<tools>`: a reply written piece by piece by the measuring run's
// fictitious provider, for run-chat-latency.ts. The provider holds the clock and the text; this
// passes each piece on as it arrives, as an agent's own CLI does. In a Bot's chat it posts the whole
// reply with channel_post once written, as a Bot does.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const TOOL_MS = 150

/** The last one asked for: a Bot's prompt can carry earlier posts. */
export const streams = (text) =>
  [...text.matchAll(/E2E_STREAM:(\d+),(\d+),(\d+),(\d+) (R\d+)\b/g)].at(-1)

export async function stream({ call, send, log, sessionId, text, channelId }) {
  const [, wait, pieces, every, tools, round] = streams(text)
  const update = (fields) =>
    send({ method: 'session/update', params: { sessionId, update: fields } })

  log({ sessionId, event: 'stream-prompt', round, at: performance.timeOrigin + performance.now() })
  for (let n = 1; n <= Number(tools); n++) {
    const toolCallId = randomUUID()

    update({
      toolCallId,
      sessionUpdate: 'tool_call',
      title: `Read step-${String(n)}.md`,
      kind: 'read',
      status: 'in_progress',
      rawInput: { file_path: `docs/step-${String(n)}.md` },
    })
    await new Promise((resolve) => setTimeout(resolve, TOOL_MS))
    update({ toolCallId, sessionUpdate: 'tool_call_update', status: 'completed' })
  }
  const provider = readFileSync(join(dirname(process.env.E2E_ACP_LOG), 'provider-url'), 'utf8')
  const response = await fetch(
    `${provider}/?round=${round}&wait=${wait}&pieces=${pieces}&every=${every}`,
  )
  const decoder = new TextDecoder()
  let written = ''

  for await (const piece of response.body) {
    const words = decoder.decode(piece, { stream: true })

    written += words
    if (!channelId)
      update({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: words },
      })
  }
  if (channelId)
    await call(sessionId, 'channel_post', { label: 'Answer', channelId, text: written })

  return { stopReason: 'end_turn' }
}
