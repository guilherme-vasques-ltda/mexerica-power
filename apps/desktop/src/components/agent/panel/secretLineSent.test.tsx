import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ConnectCardContextValue } from './connectCardContext'
import type { ReplyQuestion } from './replyTarget'
import type { ReactNode } from 'react'

// The reason field's voice input reads the team role, which needs no query client here.
mock.module('../../../hooks/useTeamRole', () => ({ useTeamRole: () => 'ADMINISTRATOR' }))
mock.module('../MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))

const SECRET = 'hunter2'
const saves: string[] = []
/** Holds the next save until it is called. */
let gate: Promise<void> | undefined
const save = async (value: string) => {
  saves.push(value)
  await gate
}
const dom = new Window()
const device = { id: 'd1', name: 'Mac', state: 'enrolled' }

Object.assign(dom, {
  api: {
    vaultStatus: async () => ({ thisDeviceId: 'd1', devices: [device] }),
    vaultItems: async () => [],
    vaultSet: (_name: string, value: string) => save(value),
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { t } = await import('../../../i18n')
const { queryClient } = await import('../../../lib/query/client')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { VaultSecretCard } = await import('../../../mexerica/vault-card/VaultSecretCard')
const { ConnectCardContext } = await import('./connectCardContext')
const { SecretCard } = await import('./SecretCard')
const { useCardSend } = await import('./useCardSend')

const box = dom.document.createElement('div')

dom.document.body.append(box)
let root = createRoot(box as unknown as HTMLElement)
const lines: { to: string; text: string; question?: string }[] = []
/** What the composer answers the next lines with; the last one stays. */
let answers: unknown[] = []

type Shown = { conversation?: string; revision?: number; closed?: boolean }

const asked = (conversation: string, { revision = 0, closed }: Shown): ReplyQuestion[] =>
  closed
    ? []
    : [{ id: `${conversation}-q`, question: 'The key', secretName: 'API_KEY', revision } as never]

/** Two conversations of the panel, one of them on screen. */
function Panel({ Card, ...shown }: Shown & { Card: typeof SecretCard | typeof VaultSecretCard }) {
  const { conversation = 'one' } = shown
  const questions = asked(conversation, shown)
  const send = useCardSend(conversation, questions, ((
    text: string,
    _files: string[],
    _kind: undefined,
    question?: string,
  ) => {
    lines.push({ to: conversation, text, question })

    return answers.length > 1 ? answers.shift() : answers[0]
  }) as never)
  const value: ConnectCardContextValue = {
    send,
    openQuestions: questions,
    saveSecret: async (_name, secret) => {
      await save(secret)

      return `/run/secrets/${String(saves.length)}`
    },
  }

  return (
    <ConnectCardContext value={value}>
      {['one', 'two'].map((id) => (
        <section key={id} data-conversation={id}>
          <Card
            toolCallId={`${id}-q`}
            name="API_KEY"
            reason="The key"
            state={id === conversation && !shown.closed ? 'open' : 'closed'}
          />
        </section>
      ))}
    </ConnectCardContext>
  )
}

const cards = [
  { name: 'runtime', Card: SecretCard, button: 'Send securely', where: t('Saved on the runtime.') },
  {
    name: 'Vault',
    Card: VaultSecretCard,
    button: 'Save to the Vault',
    where: t('Saved to the Vault.'),
  },
]
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))
const show = async (Card: (typeof cards)[number]['Card'], shown: Shown = {}) => {
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext value={{ id: 'u1' } as never}>
          <Panel Card={Card} {...shown} />
        </CurrentUserContext>
      </QueryClientProvider>,
    ),
  )
  await settle()
}
const first = () => box.querySelector('[data-conversation="one"]')!
const again = () =>
  [...first().querySelectorAll('button')].find((b) => b.textContent === 'Try again')
const offered = () => (first().textContent ?? '').includes('Your message was not sent.')
const press = async (label: string) => {
  const button = [...first().querySelectorAll('button')].find((b) => b.textContent === label)

  assert.equal(button?.disabled, false, `${label} in: ${first().textContent ?? ''}`)
  await act(async () => button?.click())
  await settle()
}
const saveSecret = async (label: string) => {
  const field = first().querySelector('input')!

  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      SECRET,
    )
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await press(label)
}

afterEach(async () => {
  await act(async () => root.unmount())
  root = createRoot(box as unknown as HTMLElement)
  // The secret is written once where it belongs, and is in no line, screen or cache after that.
  const kept = queryClient.getMutationCache().getAll()

  assert.doesNotMatch(
    JSON.stringify([lines, kept.map(({ state }) => state)]) + box.innerHTML,
    new RegExp(SECRET),
  )
  queryClient.clear()
  lines.length = 0
  saves.length = 0
  gate = undefined
})

for (const { name, Card, button, where } of cards) {
  for (const [said, refusal] of [
    ['false', () => false],
    ['a promise of false', () => Promise.resolve(false)],
  ] as const)
    test(`${name}: the composer answers ${said}, so the card offers the line again`, async () => {
      const slow = Promise.withResolvers<boolean>()

      answers = [refusal(), refusal(), slow.promise]
      await show(Card)
      await saveSecret(button)
      assert.ok(offered(), first().textContent ?? '')
      assert.ok(first().textContent?.includes(where), 'the secret itself was saved')
      assert.equal(first().querySelector('input'), null)

      await press('Try again')
      assert.ok(offered(), 'refused again')
      await press('Try again')
      assert.equal(again()?.disabled, true, 'one at a time')
      await act(async () => slow.resolve(true))
      await settle()
      assert.equal(offered(), false)
      assert.ok(first().textContent?.includes(where))
      assert.deepEqual(saves, [SECRET])
      assert.equal(lines.length, 3)
      assert.equal(new Set(lines.map((line) => JSON.stringify(line))).size, 1, 'the same line')
      assert.equal(lines[0]?.question, 'one-q')
    })

  for (const [said, taken] of [
    ['true', () => true],
    ['a promise of true', () => Promise.resolve(true)],
    ['nothing, as the Inbox does', () => undefined],
  ] as const)
    test(`${name}: the composer answers ${said}, so the line went once`, async () => {
      answers = [taken()]
      await show(Card)
      await saveSecret(button)
      assert.equal(offered(), false)
      assert.ok(first().textContent?.includes(where))
      assert.equal(lines.length, 1)
      assert.deepEqual(saves, [SECRET])
    })

  test(`${name}: the line stays with its own conversation`, async () => {
    const saving = Promise.withResolvers<void>()

    gate = saving.promise
    answers = [true]
    await show(Card)
    await saveSecret(button)
    await show(Card, { conversation: 'two' })
    await act(async () => saving.resolve())
    await settle()
    assert.deepEqual(lines, [])
    assert.doesNotMatch(box.textContent ?? '', /was not sent/)

    await show(Card)
    assert.ok(offered(), first().textContent ?? '')
    await press('Try again')
    assert.deepEqual(
      lines.map(({ to, question }) => [to, question]),
      [['one', 'one-q']],
    )
    assert.deepEqual(saves, [SECRET])
    assert.equal(offered(), false)
  })

  test(`${name}: a changed question drops the refused line and asks again; a closed one says so`, async () => {
    answers = [false]
    await show(Card)
    await saveSecret(button)
    await show(Card, { closed: true })
    assert.equal(offered(), false)
    assert.match(first().textContent ?? '', /This request is closed\./)
    await show(Card)
    assert.ok(offered())

    await show(Card, { revision: 1 })
    assert.equal(offered(), false)
    assert.equal(first().querySelector('input')?.value, '')
    assert.match(first().textContent ?? '', /The Agent changed this question\./)
    assert.equal(lines.length, 1)
    await saveSecret(button)
    assert.ok(offered(), 'the new line can be sent again too')
    assert.equal(saves.length, 2)
  })
}
