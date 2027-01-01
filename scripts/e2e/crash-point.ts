// Kills the server, without a word, at one exact line of the product (MEP-2656). The scenario arms it
// by writing {"point","text","left"} to E2E_CRASH_FILE; each death is written to E2E_CRASH_LOG.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

import { plugin } from 'bun'

import './cli-release-stub.ts'

const FILE = process.env.E2E_CRASH_FILE!
const LOG = process.env.E2E_CRASH_LOG!

Object.assign(globalThis, {
  e2eCrash: (point: string, text: string, more: { fireId?: string } = {}) => {
    const armed = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8') || '{}') : {}

    if (armed.point !== point || !armed.left || !text.includes(armed.text)) return
    // The second death is the same fire's, not the next minute's.
    if (armed.fireId && armed.fireId !== more.fireId) return
    writeFileSync(FILE, JSON.stringify({ ...armed, ...more, left: armed.left - 1 }))
    appendFileSync(LOG, `${JSON.stringify({ at: Date.now(), point, text, ...more })}\n`)
    process.kill(process.pid, 'SIGKILL')
  },
})

const POINTS: { file: RegExp; after: string; call: string; swap?: string[] }[] = [
  {
    // The whole answer was heard, and nothing of it is stored yet.
    file: /\/routes\/agent\/chat-preview-store\.ts$/,
    after: 'messages: ReturnType<typeof uiMessagesToTranscript>) {\n',
    call: "  globalThis.e2eCrash('heard', JSON.stringify(messages))\n",
  },
  {
    // A webhook was accepted, and its message is not stored yet.
    file: /\/lib\/agent\/trigger-executor\.ts$/,
    after: "throw new Error('Cannot execute a trigger without an id')\n",
    call: "  globalThis.e2eCrash('webhook', JSON.stringify(webhookPayload ?? ''))\n",
  },
  {
    // The post is stored, and no Agent was told of it yet.
    file: /\/lib\/agent\/channel-chat\.ts$/,
    after: 'if (duplicate || (!topicReply && !(await persist()))) return false\n',
    call: "globalThis.e2eCrash('stored', post.text)\n",
  },
  {
    // A queued GitHub event is running, and nothing of it is stored yet. GitHub's word that the
    // conversation may hear of it is simulated: every other step is the product's.
    file: /\/lib\/agent\/resource-turn\.ts$/,
    after: '  if (!owner) return false\n',
    call: "  globalThis.e2eCrash('event', owner.summary, { fireId: owner.messageId })\n",
    swap: [
      'await authorizedResourceTurn(data)',
      "await import('./db').then(async ({ getConversationBySessionId }) => ({ conversation: (await getConversationBySessionId(data.sessionId))!, resource: { id: data.resourceId, provider: 'github', key: 'acme/app#1', url: 'https://github.com/acme/app/pull/1', title: 'Pull 1' } }) as never)",
    ],
  },
]

plugin({
  name: 'e2e-crash-point',
  setup(build) {
    for (const { file, after, call, swap = ['', ''] } of POINTS)
      build.onLoad({ filter: file }, ({ path }) => {
        const source = readFileSync(path, 'utf8')

        if (!source.includes(after) || !source.includes(swap[0]!))
          throw new Error(`The crash point is gone from ${path}`)

        return {
          contents: source.replace(after, () => after + call).replace(swap[0]!, () => swap[1]!),
          loader: 'ts',
        }
      })
  },
})
