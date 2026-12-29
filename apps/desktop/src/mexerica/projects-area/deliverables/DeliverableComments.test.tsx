import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { DeliverableComment } from './comments'
import type { Deliverable, DeliverablesOperation } from './contract'
import type { ProjectOperation, ProjectResponse } from '../../projects/contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'pt-BR')
notifyManager.setScheduler(queueMicrotask)

const team = 'team-a'
const projectId = '00000000-0000-4000-8000-000000000001'
const deliverableId = '10000000-0000-4000-8000-000000000001'
const commentId = '20000000-0000-4000-8000-000000000001'
const owner = 'owner'
const at = '2026-12-19T18:00:00.000Z'
const UNCONFIRMED = 'Não foi possível confirmar o que aconteceu com esta mensagem.'
const messages: string[] = []
const ops: DeliverablesOperation[] = []
const started: {
  streamId: string
  sessionId: string
  locale?: string
  messages: { parts?: { text?: string }[] }[]
}[] = []
const item: Deliverable = {
  id: deliverableId,
  projectId,
  folder: '',
  kind: 'plan',
  title: 'Plano da vitrine',
  status: 'in_progress',
  link: null,
  source: { by: 'bot', userId: owner, botId: 'b-1', sessionId: 's-1' },
  revision: 2,
  createdAt: at,
  updatedAt: at,
  canManage: true,
  content: 'Abrir a loja nova em março.',
}
const comment = (over: Partial<DeliverableComment> = {}): DeliverableComment => ({
  id: commentId,
  number: 1,
  anchor: { quote: 'loja nova', prefix: 'Abrir a ', suffix: ' em março.' },
  body: 'Qual loja?',
  author: { by: 'person', userId: owner },
  replies: [],
  status: 'open',
  createdAt: at,
  detached: false,
  ...over,
})
let capabilities: Record<string, number> = { projects: 1, deliverables: 1, deliverableComments: 1 }
let comments: DeliverableComment[] = []
let canComment = true
let failures = 0
let replyFails = false

type Frame = { streamId: string; event: { type: string; error?: string } }

const listeners = new Set<(frame: Frame) => void>()
/** The answer each start gets at once; null leaves it waiting for `answer`. */
let outcome: Frame['event'] | null = { type: 'queued' }

function answer(streamId: string | undefined, event: Frame['event']) {
  for (const listener of [...listeners]) listener({ streamId: streamId ?? '', event })
}

Object.assign(dom, {
  api: {
    agentListConversations: async () => ({
      conversations: [
        {
          sessionId: 's-1',
          title: 'Ana',
          mexericaProjectId: projectId,
          agentRuntime: 'claude-code',
          lastActiveAt: at,
          createdAt: at,
        },
      ],
      nextCursor: null,
    }),
    onAgentEvent: (listener: (frame: Frame) => void) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    agentStart: async (args: (typeof started)[number]) => {
      started.push(args)
      if (outcome) answer(args.streamId, outcome)
    },
    mexericaProjects: async (_teamId: string, raw: ProjectOperation): Promise<ProjectResponse> => {
      if (raw.kind === 'capabilities') return { ok: true, value: capabilities }
      if (raw.kind === 'list') return { ok: true, value: { projects: [] } }
      const op = raw as DeliverablesOperation

      ops.push(op)
      if (op.kind === 'deliverable') return { ok: true, value: { item } }
      if (
        (op.kind === 'deliverableComments' && failures > 0) ||
        (op.kind === 'replyDeliverableComment' && replyFails)
      ) {
        if (op.kind === 'deliverableComments') failures -= 1

        return {
          ok: false,
          status: 500,
          message: `__ATLAS_API_ERROR__${JSON.stringify({ message: 'Internal error', code: 'internal_error' })}`,
        }
      }
      if (op.kind === 'deliverableComments')
        return { ok: true, value: { items: comments, canComment } }
      if (op.kind === 'createDeliverableComment')
        return {
          ok: true,
          value: {
            item: comment({
              id: '20000000-0000-4000-8000-000000000002',
              number: 2,
              anchor: op.anchor,
              body: op.body,
            }),
          },
        }
      if (op.kind === 'setDeliverableCommentStatus')
        return { ok: true, value: { item: comment({ status: op.status }) } }
      if (op.kind === 'replyDeliverableComment')
        return {
          ok: true,
          value: {
            item: comment({
              replies: [
                {
                  id: 'r-1',
                  body: op.body,
                  author: { by: 'person', userId: owner },
                  createdAt: at,
                },
              ],
            }),
          },
        }

      return { ok: true, value: { items: [] } }
    },
  },
})

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: owner }) }))
mock.module('../../../lib/bindingAccess', () => ({
  useTeamMembers: () => [],
  memberDisplayName: (member: { name: string }) => member.name,
}))
mock.module('../../../components/ui/toast', () => ({
  toast: {
    success: (text: string) => messages.push(text),
    error: (text: string) => messages.push(text),
    // As the real one: a request that outlived its account says nothing.
    apiError: (title: string, error: Error) => {
      if (error.message !== 'AccountChangedError') messages.push(title)
    },
  },
}))
mock.module('../../../components/agent/MessageResponse', () => ({
  MessageResponse: (props: { children: string }) =>
    createElement('p', { 'data-testid': 'deliverable-doc' }, props.children),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { DeliverablePage } = await import('./DeliverablePage')

const text = (view: { container: Element }) => view.container.textContent ?? ''
const buttons = (view: { container: Element }, label: string) =>
  [...view.container.querySelectorAll('button')].filter(
    (entry) => entry.textContent?.trim() === label,
  )

function button(view: { container: Element }, label: string) {
  const match = buttons(view, label)[0]

  assert.ok(match, `Missing ${label} in ${text(view)}`)

  return match
}
async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
async function mount() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(DeliverablePage, {
        teamId: team,
        projectId,
        deliverableId,
        onOpenConversation: () => undefined,
      }),
    )
  })

  return {
    container,
    close: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}
async function type(view: { container: Element }, label: string, value: string) {
  const field = view.container.querySelector(`textarea[aria-label="${label}"]`)
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(field && setter, `Missing field ${label}`)
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
}

afterEach(() => {
  queryClient.clear()
  capabilities = { projects: 1, deliverables: 1, deliverableComments: 1 }
  comments = []
  canComment = true
  failures = 0
  replyFails = false
  item.kind = 'plan'
  messages.length = 0
  ops.length = 0
  started.length = 0
  listeners.clear()
  outcome = { type: 'queued' }
})

test('a server without comments shows the text alone and never asks for them', async () => {
  capabilities = { projects: 1, deliverables: 1 }
  const view = await mount()

  try {
    await settle(() => text(view).includes('Abrir a loja nova'), 'the text')
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    assert.equal(view.container.querySelector('aside'), null)
    assert.equal(
      ops.some((op) => op.kind === 'deliverableComments'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('selecting a passage starts a comment held by it, sent with the text around it', async () => {
  const view = await mount()

  try {
    await settle(() => text(view).includes('Nenhum comentário aberto.'), 'the empty panel')
    assert.match(text(view), /Selecione um trecho do texto para comentar\./)
    const doc = view.container.querySelector('[data-testid="deliverable-doc"]')
    const node = doc?.firstChild as Node
    const range = dom.document.createRange()

    range.setStart(node as never, 8)
    range.setEnd(node as never, 17)
    const selection = dom.document.getSelection()

    selection?.removeAllRanges()
    selection?.addRange(range)
    await act(async () => {
      doc?.dispatchEvent(new dom.MouseEvent('mouseup', { bubbles: true }) as never)
    })
    await settle(() => Boolean(view.container.querySelector('textarea')), 'the composer')
    await type(view, 'Escreva um comentário', 'Qual loja?')
    await act(async () => button(view, 'Comentar').click())
    await settle(() => text(view).includes('Abertos (1)'), 'the new comment')
    const sent = ops.find((op) => op.kind === 'createDeliverableComment')

    assert.deepEqual(sent, {
      kind: 'createDeliverableComment',
      projectId,
      deliverableId,
      anchor: { quote: 'loja nova', prefix: 'Abrir a ', suffix: ' em março.' },
      body: 'Qual loja?',
    })
  } finally {
    await view.close()
  }
})

test('open, resolved and all filter the panel; resolving and reopening go to the server', async () => {
  comments = [
    comment(),
    comment({
      id: '20000000-0000-4000-8000-000000000003',
      number: 2,
      body: 'Já feito',
      status: 'resolved',
    }),
  ]
  const view = await mount()

  try {
    await settle(() => text(view).includes('Qual loja?'), 'the comments')
    assert.equal(text(view).includes('Já feito'), false)
    await act(async () => button(view, 'Resolvidos (1)').click())
    assert.match(text(view), /Já feito/)
    assert.equal(text(view).includes('Qual loja?'), false)
    await act(async () => button(view, 'Todos (2)').click())
    assert.match(text(view), /Qual loja\?[\s\S]*Já feito/)
    await act(async () => button(view, 'Abertos (1)').click())
    await act(async () => button(view, 'Resolver').click())
    await settle(() => text(view).includes('Abertos (0)'), 'the resolved comment')
    assert.ok(
      ops.some(
        (op) =>
          op.kind === 'setDeliverableCommentStatus' &&
          op.commentId === commentId &&
          op.status === 'resolved',
      ),
    )
  } finally {
    await view.close()
  }
})

test('a reply goes to its comment', async () => {
  comments = [comment()]
  const view = await mount()

  try {
    await settle(() => text(view).includes('Qual loja?'), 'the comment')
    await act(async () => button(view, 'Responder').click())
    await type(view, 'Escreva uma resposta', 'A da Rua 7')
    await act(async () => buttons(view, 'Responder').at(-1)?.click())
    await settle(() => text(view).includes('A da Rua 7'), 'the reply')
    assert.ok(ops.some((op) => op.kind === 'replyDeliverableComment' && op.body === 'A da Rua 7'))
  } finally {
    await view.close()
  }
})

test('who only reads sees the comments without ways to change them', async () => {
  comments = [comment()]
  canComment = false
  const view = await mount()

  try {
    await settle(() => text(view).includes('Qual loja?'), 'the comment')
    assert.match(text(view), /Você pode ler os comentários, mas não comentar\./)
    assert.equal(buttons(view, 'Responder').length, 0)
    assert.equal(buttons(view, 'Resolver').length, 0)
    assert.equal(view.container.querySelector('textarea'), null)
    assert.equal(buttons(view, 'Enviar para o Agente').length, 0)
  } finally {
    await view.close()
  }
})

test('a comment whose passage left the text says so', async () => {
  comments = [
    comment({ detached: true, anchor: { quote: 'vitrine azul', prefix: '', suffix: '' } }),
  ]
  const view = await mount()

  try {
    await settle(() => text(view).includes('Este trecho não está mais no texto.'), 'the loose note')
    assert.ok(text(view).includes('vitrine azul'))
  } finally {
    await view.close()
  }
})

test('Send to Bot asks the source conversation as the composer does', async () => {
  comments = [comment()]
  const view = await mount()

  try {
    await settle(() => buttons(view, 'Enviar para o Agente').length > 0, 'the send button')
    await act(async () => button(view, 'Enviar para o Agente').click())
    await settle(() => started.length === 1, 'the message')
    assert.equal(started[0]?.sessionId, 's-1')
    assert.equal(started[0]?.locale, dom.navigator.language)
    const sent = started[0]?.messages[0]?.parts?.[0]?.text ?? ''

    assert.ok(sent.startsWith(`Revise os comentários abertos (1) no entregável ${deliverableId},`))
    assert.doesNotMatch(sent, /Plano da vitrine/)
    assert.deepEqual(messages, ['Comentários abertos enviados ao Agente.'])
  } finally {
    await view.close()
  }
})

test('Send to Bot is busy until the outcome and one click is one message', async () => {
  comments = [comment()]
  outcome = null
  const view = await mount()

  try {
    await settle(() => buttons(view, 'Enviar para o Agente').length > 0, 'the send button')
    await act(async () => button(view, 'Enviar para o Agente').click())
    assert.equal(button(view, 'Enviando…').disabled, true)
    await act(async () => button(view, 'Enviando…').click())
    assert.equal(started.length, 1)
    assert.deepEqual(messages, [])
    await act(async () => answer(started[0]?.streamId, { type: 'queued' }))
    assert.deepEqual(messages, ['Comentários abertos enviados ao Agente.'])
    assert.equal(button(view, 'Enviar para o Agente').disabled, false)
    assert.equal(listeners.size, 0)
  } finally {
    await view.close()
  }
})

test('comments that were not sent, or that nobody can confirm, stay open to try again', async () => {
  comments = [comment()]
  const view = await mount()

  try {
    await settle(() => buttons(view, 'Enviar para o Agente').length > 0, 'the send button')
    for (const [event, words] of [
      [
        { type: 'error', error: 'HTTP 403' },
        ['Não foi possível enviar os comentários. Tente de novo.'],
      ],
      [{ type: 'chat-unconfirmed' }, [UNCONFIRMED]],
      [{ type: 'aborted' }, []],
    ] as const) {
      messages.length = 0
      outcome = event
      await act(async () => button(view, 'Enviar para o Agente').click())
      await settle(() => buttons(view, 'Enviar para o Agente').length > 0, 'the button back')
      assert.deepEqual(messages, words)
      assert.equal(button(view, 'Enviar para o Agente').disabled, false)
      assert.match(text(view), /Abertos \(1\)/)
    }
    assert.equal(started.length, 3)
    assert.equal(
      ops.some((op) => op.kind === 'setDeliverableCommentStatus'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('leaving while it waits cancels nothing, and coming back does not send it twice', async () => {
  comments = [comment()]
  outcome = null
  const left = await mount()

  await settle(() => buttons(left, 'Enviar para o Agente').length > 0, 'the send button')
  await act(async () => button(left, 'Enviar para o Agente').click())
  await left.close()
  assert.equal(started.length, 1)
  assert.equal(listeners.size, 1)
  const back = await mount()

  try {
    await settle(() => buttons(back, 'Enviar para o Agente').length > 0, 'the send button again')
    await act(async () => button(back, 'Enviar para o Agente').click())
    assert.equal(started.length, 1)
    await act(async () => answer(started[0]?.streamId, { type: 'chat-unconfirmed' }))
    // One notice on screen: the app shows equal ones once (toast.ts).
    assert.deepEqual([...new Set(messages)], [UNCONFIRMED])
    assert.equal(listeners.size, 0)
    assert.equal(button(back, 'Enviar para o Agente').disabled, false)
  } finally {
    await back.close()
  }
})

test('with no open comment there is nothing to send', async () => {
  comments = [comment({ status: 'resolved' })]
  const view = await mount()

  try {
    await settle(() => buttons(view, 'Enviar para o Agente').length > 0, 'the send button')
    assert.equal(button(view, 'Enviar para o Agente').disabled, true)
  } finally {
    await view.close()
  }
})

test('when the comments do not load, the panel says so and tries again', async () => {
  comments = [comment()]
  failures = 1
  const view = await mount()

  try {
    await settle(
      () => text(view).includes('Não foi possível carregar os comentários.'),
      'the error',
    )
    assert.equal(text(view).includes('Você pode ler os comentários, mas não comentar.'), false)
    await act(async () => button(view, 'Tentar de novo').click())
    await settle(() => text(view).includes('Qual loja?'), 'the comments after trying again')
    assert.equal(text(view).includes('Não foi possível carregar os comentários.'), false)
  } finally {
    await view.close()
  }
})

test('a file or page deliverable shows its text without the comments', async () => {
  item.kind = 'file'
  const view = await mount()

  try {
    await settle(() => text(view).includes('Abrir a loja nova'), 'the text')
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    assert.equal(view.container.querySelector('aside'), null)
    assert.equal(
      ops.some((op) => op.kind === 'deliverableComments'),
      false,
    )
  } finally {
    await view.close()
  }
})

const written = (view: { container: Element }) =>
  view.container.querySelector('textarea')?.value ?? null
const readAgain = () =>
  act(async () =>
    queryClient.invalidateQueries({ predicate: (q) => q.queryKey.includes('comments') }),
  )

async function replying() {
  comments = [comment()]
  const view = await mount()

  await settle(() => text(view).includes('Qual loja?'), 'the comment')
  await act(async () => button(view, 'Responder').click())
  await type(view, 'Escreva uma resposta', 'A da Rua 7')

  return view
}

test('a failed read hides the comments and keeps the reply being written', async () => {
  const view = await replying()

  try {
    const field = view.container.querySelector('textarea')

    failures = 1
    await readAgain()
    assert.match(text(view), /Não foi possível carregar os comentários\./)
    assert.doesNotMatch(text(view), /Qual loja\?|Resolver/)
    assert.equal(written(view), 'A da Rua 7')
    await act(async () => button(view, 'Tentar de novo').click())
    await settle(() => text(view).includes('Qual loja?'), 'the comments again')
    assert.equal(written(view), 'A da Rua 7')
    // The same field all along: the cursor does not leave it.
    assert.ok(view.container.querySelector('textarea') === field)
  } finally {
    await view.close()
  }
})

test('a reply that was not sent stays when the comments do not load either', async () => {
  const view = await replying()

  try {
    replyFails = true
    failures = 1
    await act(async () => buttons(view, 'Responder').at(-1)?.click())
    await settle(() => failures === 0, 'the read after the failure')
    assert.equal(written(view), 'A da Rua 7')
    replyFails = false
    await act(async () => buttons(view, 'Responder').at(-1)?.click())
    await settle(() => written(view) === null, 'the reply sent')
    assert.equal(ops.filter((op) => op.kind === 'replyDeliverableComment').length, 2)
  } finally {
    await view.close()
  }
})

test('a comment resolved meanwhile stays on screen while its reply is written', async () => {
  const view = await replying()

  try {
    comments = [comment({ status: 'resolved' })]
    await readAgain()
    await settle(() => text(view).includes('Abertos (0)'), 'the resolved comment')
    assert.match(text(view), /Qual loja\?/)
    assert.equal(written(view), 'A da Rua 7')
    await act(async () => button(view, 'Cancelar').click())
    assert.doesNotMatch(text(view), /Qual loja\?/)
  } finally {
    await view.close()
  }
})
