import { toMarkdown } from '@mexerica/chat-ui'
import { describe, expect, test } from 'bun:test'

import { outcomeBody } from '@/lib/push/turn-outcome'
import { SlackAgentRunSink } from '@/lib/slack/stream-sink'

const CARD = {
  v: 1,
  type: 'info-card',
  props: { title: 'Pedidos da semana', stats: [{ label: 'Pedidos', value: 1240 }] },
}
const FENCE = `\`\`\`mexerica-ui\n${JSON.stringify(CARD)}\n\`\`\``
const frame = (payload: Record<string, unknown>) => `data: ${JSON.stringify(payload)}\n\n`

function sinkPosts() {
  const posts: string[] = []
  const statuses: string[] = []
  const sink = new SlackAgentRunSink(
    (text) => {
      posts.push(text)

      return Promise.resolve()
    },
    (text) => statuses.push(text),
  )

  return { posts, statuses, sink }
}

// Slack, Discord and WhatsApp replies all go through SlackAgentRunSink.
describe('a block in a chat app reply (MEP-1096)', () => {
  test('a fence in the reply goes out as its text, never JSON', async () => {
    const { posts, sink } = sinkPosts()

    sink.frame(frame({ type: 'text-start', id: 'a' }))
    sink.frame(frame({ type: 'text-delta', id: 'a', delta: `Resumo:\n\n${FENCE}\n\nFim.` }))
    await sink.settle()

    expect(posts).toEqual([`Resumo:\n\n${toMarkdown(CARD as never)}\n\nFim.`])
    expect(sink.replyTail()).not.toContain('mexerica-ui')
  })

  test('a render_ui call is said in line with the reply, with no status line', async () => {
    const { posts, statuses, sink } = sinkPosts()

    sink.frame(frame({ type: 'text-start', id: 'a' }))
    sink.frame(frame({ type: 'text-delta', id: 'a', delta: 'Resumo:' }))
    sink.frame(
      frame({ type: 'tool-input-available', toolCallId: 'u1', toolName: 'render_ui', input: CARD }),
    )
    sink.frame(frame({ type: 'tool-output-available', toolCallId: 'u1', output: CARD }))
    sink.frame(frame({ type: 'text-start', id: 'b' }))
    sink.frame(frame({ type: 'text-delta', id: 'b', delta: 'Fim.' }))
    await sink.settle()

    expect(posts).toEqual([`Resumo:\n\n${toMarkdown(CARD as never)}\n\nFim.`])
    expect(statuses).toEqual([])
  })

  test('a failed render_ui call says nothing', async () => {
    const { posts, sink } = sinkPosts()

    sink.frame(
      frame({ type: 'tool-input-available', toolCallId: 'u1', toolName: 'render_ui', input: {} }),
    )
    sink.frame(frame({ type: 'tool-output-error', toolCallId: 'u1', errorText: 'invalid' }))
    await sink.settle()

    expect(posts).toEqual([])
  })

  test('a notification shows the block as text', () => {
    const body = outcomeBody({ kind: 'finished', text: `Resumo:\n\n${FENCE}` }, null)

    expect(body).toContain('Pedidos da semana')
    expect(body).not.toContain('mexerica-ui')
    expect(body).not.toContain('{')
  })
})
