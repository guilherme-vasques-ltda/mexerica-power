// Requests as each adapter itself built them (`recorded.json`: Claude, Codex, OpenCode, Grok and
// Antigravity with a simulated model; Cursor by its own request builder), taken through the server
// to what the cards receive. `cards.json` is that, and the Desktop's test draws it.
import { expect, test } from 'bun:test'

import { answerPermissionRequest } from '@/lib/claude-code-preview/openab-acp-permission'
import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { UNNAMED } from '@/mexerica/dispatched-tool/permission-name'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { createPreviewToolLog } from '@/routes/agent/chat-preview-tool-log'
import { handlePreviewToolUpdate } from '@/routes/agent/chat-preview-tool-update'

import cards from './cards.json'
import recorded from './recorded.json'

import type { PreviewToolCall } from '@/lib/claude-code-preview/decision-waiter'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

usePlanFirst(noPlanFirst)

useReservedBoundary(noReservedBots)

type Frame = Record<string, unknown>
type Recorded = { update?: Frame; request?: Frame }

/** What the cards get: the waiting request, and the step of the conversation. */
async function cardOf(frames: Recorded[]) {
  const log = createPreviewToolLog()
  const sent: Frame[] = []
  const emit = (frame: Frame) => {
    sent.push(frame)
  }
  const handleTool = (update: Extract<PreviewAgentUpdate, { kind: 'tool' }>) =>
    handlePreviewToolUpdate(emit, log, update)
  let waiting: PreviewToolCall | undefined

  for (const { update, request } of frames) {
    if (update) {
      const parsed = parseToolUpdate(String(update.toolCallId), update)

      if (parsed.kind === 'tool') handleTool(parsed)
    }
    if (!request) continue
    await answerPermissionRequest({
      params: request,
      send: () => {},
      targets: [
        {
          sessionId: String(request.sessionId),
          onPermissionRequest: (asked) =>
            handleOpenAbPermissionRequest(
              {
                userId: 'user',
                conversationId: 'conversation',
                request: asked,
                knownTool: log.states.get(asked.toolCall.toolCallId),
                emit,
                handleTool,
              },
              {
                getSessionBypass: () => Promise.resolve(false),
                hasPendingMessages: () => Promise.resolve(false),
                skybergaChat: () => Promise.resolve(null),
                registerWait: ({ toolCall, ...wait }) => {
                  waiting = toolCall

                  return Promise.resolve({ ...wait, toolCall, waitId: 'wait', createdAt: 1 })
                },
                awaitDecision: () => Promise.resolve({ timedOut: true, reason: 'timeout' }),
              },
            ),
        },
      ],
    })
  }
  const at = sent.findIndex((frame) => frame.type === 'tool-approval-request')
  const step = sent.slice(0, at).findLast((frame) => frame.type === 'tool-input-available')

  return {
    title: waiting?.title,
    input: waiting?.input,
    step: { toolName: step?.toolName, input: step?.input, title: sent[at]?.title },
  }
}

test('each adapter request reaches the cards with what it asks', async () => {
  const drawn: Record<string, unknown> = {}

  for (const [name, frames] of Object.entries(recorded))
    drawn[name] = await cardOf(frames as Recorded[])
  if (process.env.WRITE_CARDS)
    await Bun.write(`${import.meta.dir}/cards.json`, `${JSON.stringify(drawn, null, 2)}\n`)

  expect(drawn).toEqual(cards)
})

/** The notice of a Codex adapter from before it counted its files. */
const older = (frames: Recorded[], keep: (path: string) => boolean = () => true) =>
  frames.map(({ update, ...frame }) => ({
    ...frame,
    ...(update && {
      update: {
        ...update,
        content: (update.content as { path: string }[])
          .filter(({ path }) => keep(path))
          .map((entry) => ({ ...entry, _meta: { kind: 'update' } })),
      },
    }),
  }))

test("an older Codex adapter's notice, which can leave a file out, names nothing", async () => {
  const lost = older(recorded['codex file'], (path) => path.endsWith('notas.txt'))

  for (const frames of [older(recorded['codex file']), older(recorded['codex move']), lost])
    expect(await cardOf(frames)).toMatchObject({ title: UNNAMED, input: undefined })
})

test('a later notice that cannot be shown whole takes the place of the first', async () => {
  const [first, ...rest] = recorded['codex file'] as Recorded[]
  const later = { update: { ...first?.update, sessionUpdate: 'tool_call_update' } }
  const [unreadable] = older([later])

  expect(await cardOf([first!, unreadable!, ...rest])).toMatchObject({ title: UNNAMED })
})
