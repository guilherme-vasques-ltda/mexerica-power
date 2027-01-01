import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { AgentProvider } from '../../types/runtime'

type Face = {
  agentId: string
  avatar?: string
  provider?: AgentProvider | null
  size?: number
  still?: boolean
  looping?: boolean
}
const faces: Face[] = []

mock.module('../../components/agent/AgentAvatar', () => ({
  AgentAvatar: (props: Face) => {
    faces.push(props)

    return createElement('i', { 'data-face': props.avatar, 'data-badge': props.provider ?? '' })
  },
}))
mock.module('../../components/agent/panel/AssistantMessage', () => ({
  AssistantMessage: (props: { message: { id: string } }) =>
    createElement(
      'div',
      { 'data-reply': props.message.id },
      createElement('div', { className: 'message-response' }, 'Oi'),
    ),
}))

const { ChatSpeakerContext, useSpeakerBox } = await import('../chat/useSpeakerBox')
const { BergaAssistantMessage, BergaTyping } = await import('./BergaSpeech')

const berga = { berga: true, sessionId: 'berga-1', agentRuntime: 'claude-code' as AgentProvider }
const bot = { sessionId: 'bot-1', agentRuntime: 'codex' as AgentProvider }

const reply = (tab: typeof berga | typeof bot, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(BergaAssistantMessage, {
      tab,
      message: { id: 'm1', role: 'assistant', parts: [] },
      streaming: false,
      now: 0,
      ...extra,
    } as never),
  )

beforeEach(() => {
  faces.length = 0
})

test("Berga's reply wears its face, the engine's badge, its name and a Bot's bubble", () => {
  const html = reply(berga)

  assert.match(html, /data-berga-speech=""/)
  assert.match(html, />Berga</)
  assert.match(html, /data-reply="m1"/)
  assert.match(html, /rounded-tl-md/)
  assert.match(html, /bg-state-selected/)
  assert.deepEqual(
    faces.map(({ agentId, avatar, provider, size, still }) => ({
      agentId,
      avatar,
      provider,
      size,
      still,
    })),
    [{ agentId: 'berga-1', avatar: 'berga', provider: 'claude-code', size: 33, still: true }],
  )
})

test('the badge is the engine that wrote the reply, when the message says', () => {
  reply(berga, {
    message: {
      id: 'm2',
      role: 'assistant',
      parts: [],
      metadata: { sender: { type: 'agent', id: 'x', displayName: 'Berga', agentRuntime: 'codex' } },
    },
  })

  assert.equal(faces[0]?.provider, 'codex')
})

test("a reply folded into the activity, or any other chat's, shows no header", () => {
  assert.doesNotMatch(reply(berga, { activityHistory: true }), /data-berga-speech|Berga/)
  assert.doesNotMatch(reply(bot), /data-berga-speech|Berga/)
  assert.equal(faces.length, 0)
})

test("Berga's typing line shows its moving face, the badge and its name beside the step", () => {
  const html = renderToStaticMarkup(
    createElement(BergaTyping, { tab: berga, className: 'status' }, 'Pensando…'),
  )

  assert.match(html, /data-berga-speech="typing"/)
  assert.match(html, />Berga</)
  assert.match(html, /<div class="status">Pensando…<\/div>/)
  assert.equal(faces[0]?.looping, true)
  assert.equal(faces[0]?.still, false)
  assert.equal(faces[0]?.provider, 'claude-code')
})

test("another chat's status line is the plain line it always was", () => {
  const html = renderToStaticMarkup(
    createElement(BergaTyping, { tab: bot, className: 'status' }, 'Pensando…'),
  )

  assert.equal(html, '<div class="status">Pensando…</div>')
  assert.equal(faces.length, 0)
})

test('a chat with a speaker of its own wears that face and name, and says so in its box', () => {
  const speaker = { id: 'bot-1', name: 'Agente do projeto', avatar: 'designer', to: 'Loja Aurora' }
  const said = (value: typeof speaker | null) =>
    renderToStaticMarkup(
      createElement(
        ChatSpeakerContext,
        { value },
        createElement(BergaAssistantMessage, {
          tab: bot,
          message: { id: 'm1', role: 'assistant', parts: [] },
          streaming: false,
          now: 0,
        } as never),
        createElement(function Box() {
          const { placeholder, hint } = useSpeakerBox()

          return createElement('label', null, placeholder, hint)
        }),
      ),
    )
  const html = said(speaker)

  assert.match(html, /data-face="designer"/)
  assert.match(html, />Agente do projeto</)
  assert.match(html, /<label>Message Loja Aurora/)
  assert.match(html, /Who answers: /)
  const plain = said(null)

  assert.doesNotMatch(plain, /data-face|data-berga-speech/)
  assert.match(plain, /<label><\/label>/)
})
