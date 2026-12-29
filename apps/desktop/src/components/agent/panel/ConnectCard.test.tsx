import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { ConnectCardContextValue } from './connectCardContext'
import type { ToolPart } from './parts'
import type { CardAnswerState } from './replyTarget'

mock.module('../../../hooks/useTeamRole', () => ({ useTeamRole: () => 'ADMINISTRATOR' }))
mock.module('../../../views/cloud/team-home-bind-flow', () => ({ TeamHomeBindFlow: () => null }))
const personalCredentials = await import('../../../views/settings/personalCredentials')
const connectPersonalCredential = mock(async () => {})

mock.module('../../../views/settings/personalCredentials', () => ({
  ...personalCredentials,
  connectPersonalCredential,
}))

const { ConnectCard, DecisionToolPart } = await import('./ConnectCard')
const { ConnectCardContext } = await import('./connectCardContext')
const { allCredentialAccess } = await import('./credentialAccess')
const { questionPart } = await import('./openQuestionParts')
const { PersonalConnectCard } = await import('./PersonalConnectCard')
const { requestQuestion } = await import('./replyTarget')

test('credential cards describe the actual destination in chat and in the Inbox', () => {
  const request = {
    id: 'request-1',
    category: 'credential',
    question: 'Enter the requested value.',
    secretName: 'EXAMPLE_VALUE',
  } as const
  const inbox = (extra: Partial<Parameters<typeof requestQuestion>[0]>) =>
    questionPart(requestQuestion({ ...request, ...extra }))
  const renderCard = (part: ToolPart) =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(DecisionToolPart, { part, now: 0, canReply: true }),
      ),
    )
  const markedInChat = {
    ...inbox({}),
    state: 'output-available',
    output: { requestId: request.id, secretDestination: 'vault' },
  } as const
  const markedInInbox = inbox({ secretDestination: 'vault' })

  for (const part of [markedInChat, markedInInbox]) {
    const card = renderCard(part)

    assert.match(card, /Saves to your Vault/)
    assert.match(card, /Agents need access to this item on their computer/)
    assert.doesNotMatch(card, /kept in a file/)
  }
  const legacy = renderCard(inbox({}))

  assert.match(legacy, /kept in a file on the computer where the Agent works/)
  assert.doesNotMatch(legacy, /Saves to your Vault/)

  const website = renderCard(
    inbox({ fields: [{ name: 'EXAMPLE_VALUE', label: 'Example' }], site: 'example.test' }),
  )

  assert.match(
    website,
    /kept in files on the computer where the Agent works, for the Agent to enter on example\.test/,
  )
  assert.doesNotMatch(website, /Saves to your Vault/)
})

const CLOSED = 'This question is no longer open. It was answered elsewhere or withdrawn.'
const OFFLINE = 'You can read this question here but not answer it.'

function setUpDom() {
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

  return dom
}

// Nothing selected: the team has no GitHub to Connect yet, the member has their own to use.
const credentials = {
  value: { ...allCredentialAccess({}), personalCredentialIds: [] },
  options: { personalCredentials: [{ provider: 'github' }] },
  onChange: mock(),
} as unknown as NonNullable<ConnectCardContextValue['credentials']>

async function render(personal: boolean, state: CardAnswerState, access = credentials) {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const card = { toolCallId: 'call-1', teamId: 'team', reason: 'Connect GitHub', state }

  await act(() =>
    root.render(
      createElement(
        ConnectCardContext.Provider,
        { value: { send: () => true, credentials: access } },
        personal
          ? createElement(PersonalConnectCard, { ...card, providers: ['github'] })
          : createElement(ConnectCard, { ...card, providers: ['github'] }),
      ),
    ),
  )
  const seen = {
    buttons: container.querySelectorAll('button').length,
    text: container.textContent,
  }

  await act(() => root.unmount())

  return seen
}

for (const personal of [false, true]) {
  test(`a ${personal ? 'personal ' : ''}Connect card that can't be acted on says why, and offers nothing to do`, async () => {
    for (const [state, why] of [
      ['closed', CLOSED],
      ['offline', OFFLINE],
    ] as const) {
      const seen = await render(personal, state)

      assert.equal(seen.buttons, 0, state)
      assert.ok(seen.text.includes(why), `${state}: ${seen.text}`)
    }
    // Loading is a beat, not a reason; an open card acts and needs none.
    for (const state of ['loading', 'open'] as const) {
      const seen = await render(personal, state)

      assert.ok(!seen.text.includes(CLOSED) && !seen.text.includes(OFFLINE), state)
    }
    assert.ok((await render(personal, 'open')).buttons > 0)
  })
}

// The team's GitHub, and the member's own, each already selected for the conversation.
const connected = {
  ...credentials,
  value: {
    ...allCredentialAccess({ githubInstallations: [{ installationId: 'i1' }] }),
    personalCredentialIds: ['github'],
  },
  options: { ...credentials.options, githubInstallations: [{ installationId: 'i1' }] },
} as unknown as NonNullable<ConnectCardContextValue['credentials']>

for (const personal of [false, true]) {
  test(`a ${personal ? 'personal ' : ''}Connect card answered by connecting says Connected, not that it was withdrawn`, async () => {
    const seen = await render(personal, 'closed', connected)

    assert.ok(seen.text.includes('Connected'), seen.text)
    assert.ok(!seen.text.includes(CLOSED), seen.text)
  })
}

// #5895: the member's own Gmail, never connected, is signed in to from the card.
test('a personal Connect card for a credential never connected offers Connect, which signs in and reloads', async () => {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const onOpen = mock()
  const none = {
    ...credentials,
    options: { personalCredentials: [] },
    onOpen,
  } as unknown as NonNullable<ConnectCardContextValue['credentials']>

  await act(() =>
    root.render(
      createElement(
        ConnectCardContext.Provider,
        { value: { send: () => true, credentials: none } },
        createElement(PersonalConnectCard, {
          toolCallId: 'call-1',
          teamId: 'team',
          reason: 'Connect your Gmail',
          state: 'open',
          providers: ['gmail'],
        }),
      ),
    ),
  )
  const connect = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === 'Connect',
  )

  assert.ok(connect, container.textContent)
  await act(() => (connect as unknown as HTMLElement).click())
  assert.deepEqual(connectPersonalCredential.mock.calls, [['gmail', 'team']])
  // The sign-in landing reloads the card's options, with no picker to open (a Bot chat, the Inbox).
  await act(() => {
    dom.dispatchEvent(new dom.Event(personalCredentials.PERSONAL_CREDENTIALS_CHANGED))
  })
  assert.equal(onOpen.mock.calls.length, 1)
  await act(() => root.unmount())
})

// #6511: the member's own Gmail, refused by Google, is not Connected even when the selection has it.
test('a personal Connect card for a credential that needs reconnecting offers Reconnect', async () => {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const refused = {
    ...credentials,
    value: { ...allCredentialAccess({}), personalCredentialIds: ['gmail'] },
    options: { personalCredentials: [{ provider: 'gmail', status: 'reconnect_required' }] },
  } as unknown as NonNullable<ConnectCardContextValue['credentials']>

  await act(() =>
    root.render(
      createElement(
        ConnectCardContext.Provider,
        { value: { send: () => true, credentials: refused } },
        createElement(PersonalConnectCard, {
          toolCallId: 'call-1',
          teamId: 'team',
          reason: 'Connect your Gmail',
          state: 'open',
          providers: ['gmail'],
        }),
      ),
    ),
  )
  const reconnect = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === 'Reconnect',
  )

  assert.ok(!container.textContent?.includes('Connected'), container.textContent)
  assert.ok(reconnect, container.textContent)
  await act(() => (reconnect as unknown as HTMLElement).click())
  assert.deepEqual(connectPersonalCredential.mock.calls.at(-1), ['gmail', 'team'])
  await act(() => root.unmount())
})
