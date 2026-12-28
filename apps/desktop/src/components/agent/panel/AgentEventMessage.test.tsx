// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentMessageMetadata } from '../../../api/agent-types'
import type { ReactNode } from 'react'

mock.module('../MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))

const { AgentEventMessage } = await import('./AgentEventMessage')
const { parseMessageMetadata } = await import('./messageMetadata')
const { usePostJump } = await import('../../channels/postJump')

const wake = (channelPost?: unknown) => {
  const metadata = parseMessageMetadata({
    version: 1,
    sender: { type: 'system', id: 'channel:ops', displayName: 'ops' },
    source: 'agent.resource',
    sentAt: '2026-11-16T05:00:00.000Z',
    channelPost,
  })

  assert.ok(metadata)

  return metadata
}

test('a channel wake names the newest post in one line that opens the channel at it', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const opened: string[] = []
  let jump: string | undefined
  const Jump = () => {
    jump = usePostJump('ops')

    return null
  }
  const render = (metadata: AgentMessageMetadata) =>
    act(() =>
      root.render(
        createElement(
          'div',
          null,
          createElement(AgentEventMessage, {
            metadata,
            text: 'New messages in a Nuphos channel (channelId ops).',
            teamId: 'team',
            onOpenNuphosLink: (href) => opened.push(href) > 0,
          }),
          createElement(Jump),
        ),
      ),
    )

  await render(
    wake({
      id: 'post-7',
      sender: { type: 'user', id: 'mei', displayName: 'Mei Chen' },
      text: 'deploy failed on prod',
      more: 2,
    }),
  )
  const buttons = container.querySelectorAll('button')

  assert.equal(buttons.length, 1)
  assert.ok(buttons[0])
  assert.match(buttons[0].textContent ?? '', /#ops·.*Mei Chendeploy failed on prod\+2 more/)
  await act(() => (buttons[0] as unknown as HTMLElement).click())
  assert.deepEqual(opened, ['https://web.mexerica.app/teams/team/agent/ops'])
  assert.equal(jump, 'post-7')

  // A file alone, and a wake from before posts were carried: today's line.
  await render(
    wake({ id: 'p', sender: { type: 'user', id: 'mei', displayName: 'Mei' }, text: '', more: 0 }),
  )
  assert.match(container.textContent ?? '', /Mei.*Sent a file$/)
  await render(wake())
  assert.match(container.textContent ?? '', /New messages in#ops$/)

  await act(() => root.unmount())
})

test('a new Bot start notice never shows the instructions written for the Bot', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const container = new Window().document.createElement('div')
  const text = 'The person just created you (channelId 0a1b). Use channel_post.'
  const render = (id: string) => {
    const metadata = parseMessageMetadata({
      version: 1,
      sender: { type: 'system', id, displayName: 'Mexerica' },
      source: 'agent.resource',
      sentAt: '2026-12-22T00:00:00.000Z',
    })

    assert.ok(metadata)
    container.innerHTML = renderToStaticMarkup(createElement(AgentEventMessage, { metadata, text }))

    return container
  }

  for (const id of ['nuphos:bot-onboarding', 'nuphos:bot-greeting']) {
    const shown = render(id)

    assert.match(shown.textContent ?? '', /MexericaGetting started$/)
    assert.doesNotMatch(shown.innerHTML, /channelId|channel_post/)
    assert.equal(shown.querySelector('button'), null)
  }
  const asked = render('mexerica:question-explain')

  assert.match(asked.textContent ?? '', /MexericaAsked for the question in other words$/)
  assert.equal(asked.querySelector('button'), null)
  assert.match(render('trigger:other').textContent ?? '', /The person just created you/)
})

test('only exact Autopilot resource senders get the corresponding badge', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const container = new Window().document.createElement('div')
  const render = (id: string, source = 'agent.resource') => {
    const metadata = parseMessageMetadata({
      version: 1,
      sender: {
        type: source === 'agent.resource' ? 'system' : 'user',
        id,
        displayName: 'Berga Autopilot',
      },
      source,
      sentAt: '2026-12-13T12:00:00.000Z',
    })

    assert.ok(metadata)
    container.innerHTML = renderToStaticMarkup(
      createElement(AgentEventMessage, { metadata, text: 'Run only the tests.' }),
    )
    assert.match(container.textContent ?? '', /Berga Autopilot/)
    assert.equal(container.querySelector('button')?.textContent, 'Run only the tests.')

    return [...container.querySelectorAll('span')]
      .map((span) => span.textContent)
      .filter((text) => text === 'Approved reply' || text === 'Auto nudge')
  }

  assert.deepEqual(render('berga-autopilot:assisted'), ['Approved reply'])
  assert.deepEqual(render('berga-autopilot:auto'), ['Auto nudge'])
  assert.deepEqual(render('berga-autopilot:assisted:fake'), [])
  assert.deepEqual(render('trigger:other'), [])
  assert.deepEqual(render('berga-autopilot:assisted', 'nuphos'), [])
})

test('an answer that came after the deadline is told to the agent and not to the person', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const metadata = parseMessageMetadata({
    version: 1,
    sender: { type: 'system', id: 'nuphos:decision', displayName: 'Nuphos' },
    source: 'agent.resource',
    sentAt: '2026-12-25T00:00:00.000Z',
  })
  const render = (text: string) => {
    assert.ok(metadata)

    return renderToStaticMarkup(createElement(AgentEventMessage, { metadata, text }))
  }

  assert.equal(
    render(
      'The person answered approval card "exec-1" for "OpenAB tool" after its deadline: allow.',
    ),
    '',
  )
  assert.notEqual(render('Something else happened.'), '')
})
