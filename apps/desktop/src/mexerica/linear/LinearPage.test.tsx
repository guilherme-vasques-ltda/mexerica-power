import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  LinearAccountView,
  LinearCapabilities,
  LinearStatus,
  LinearVerb,
} from '../../../shared/mexerica/linear'

const ALL: LinearVerb[] = ['read', 'create', 'edit', 'comment']
const calls: { name: string; args: unknown[] }[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (...args: unknown[]) => calls.push({ name: 'error', args }),
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: (...args: unknown[]) => calls.push({ name: 'success', args }),
  },
}))
mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: (props: {
    open: boolean
    title: string
    description: string
    confirmLabel: string
    onConfirm: () => void
  }) =>
    props.open
      ? createElement(
          'div',
          { role: 'alertdialog' },
          props.title,
          props.description,
          createElement('button', { type: 'button', onClick: props.onConfirm }, props.confirmLabel),
        )
      : null,
}))
mock.module('../../components/channels/channelParts', () => ({
  ChatIcon: (props: { title: string }) => createElement('i', { 'data-face': props.title }),
}))

let role = 'ADMINISTRATOR'
let bots = [
  { sessionId: 'b1', title: 'Agenda' },
  { sessionId: 'b2', title: 'Vendas' },
]

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => role }))
mock.module('../connector-accounts/use-own-bots', () => ({ useOwnBots: () => bots }))

const atlasError = (code: string, message = '') =>
  new Error(`Error invoking remote method: __ATLAS_API_ERROR__${JSON.stringify({ code, message })}`)

const capabilities = (extra: Partial<LinearCapabilities> = {}): LinearCapabilities => ({
  accounts: true,
  keys: true,
  oauth: true,
  workspace: true,
  grants: true,
  tools: true,
  projectLinks: true,
  links: true,
  ...extra,
})

const KEY_ID = '0123456789abcdef01234567'
const account = (extra: Partial<LinearAccountView> = {}): LinearAccountView => ({
  id: `key:${KEY_ID}`,
  source: 'key',
  name: 'Acme',
  linearUser: 'ana@example.com',
  organization: { name: 'Acme', urlKey: 'acme' },
  tokenTail: 'X9z1',
  status: 'active',
  canManage: true,
  bots: [],
  newBots: [...ALL],
  createdAt: '2026-12-19T00:00:00.000Z',
  ...extra,
})

const oauthAccount = (extra: Partial<LinearAccountView> = {}): LinearAccountView =>
  account({
    id: 'oauth:cred1',
    source: 'oauth',
    name: 'Linear 1',
    tokenTail: null,
    ...extra,
  })

const workspaceAccount = (extra: Partial<LinearAccountView> = {}): LinearAccountView =>
  account({
    id: 'workspace:bind1',
    source: 'workspace',
    name: 'Linear equipe',
    tokenTail: null,
    ...extra,
  })

const status = (
  accounts: LinearAccountView[],
  extra: { enabled?: boolean; capabilities?: Partial<LinearCapabilities> } = {},
): LinearStatus => ({
  version: 1,
  enabled: extra.enabled ?? true,
  capabilities: capabilities(extra.capabilities),
  accounts,
})

type NamedRow = {
  id: string
  displayName: string
  name: string | null
  revision: number
  editable: boolean
}

let current: LinearStatus | null = null
let listError: unknown = null
let names: Record<string, NamedRow[]> = {}

const replaceAccount = (next: LinearAccountView) => {
  if (!current) return
  current = {
    ...current,
    accounts: [...current.accounts.filter((each) => each.id !== next.id), next],
  }
}

const windowApi = {
  mexericaLinearList: async (...args: unknown[]) => {
    calls.push({ name: 'list', args })
    if (listError) throw listError

    return current
  },
  mexericaLinearConnectKey: async (...args: unknown[]) => {
    calls.push({ name: 'connectKey', args })
    const key = String(args[1])

    if (key === 'lin_api_invalida') throw atlasError('linear_key_invalid')
    if (key === 'lin_api_sem_cifra') throw atlasError('linear_unavailable')
    const created = account({ id: `key:${KEY_ID}`, name: 'Pessoal' })

    replaceAccount(created)

    return created
  },
  mexericaLinearRenameKey: async (...args: unknown[]) => {
    calls.push({ name: 'renameKey', args })
    const name = args[2] as string | null
    const updated = account({ name: name ?? 'Acme' })

    replaceAccount(updated)

    return updated
  },
  mexericaLinearDisconnectKey: async (...args: unknown[]) => {
    calls.push({ name: 'disconnectKey', args })
    if (current) {
      current = {
        ...current,
        accounts: current.accounts.filter((each) => each.id !== `key:${KEY_ID}`),
      }
    }
  },
  mexericaLinearSetBot: async (...args: unknown[]) => {
    calls.push({ name: 'setBot', args })
    const [, accountId, botId, verbs] = args as [string, string, string, LinearVerb[]]
    const found = current?.accounts.find((each) => each.id === accountId) ?? account()
    const updated = {
      ...found,
      bots: [...found.bots.filter((grant) => grant.botId !== botId), { botId, verbs }],
    }

    replaceAccount(updated)

    return updated
  },
  mexericaLinearSetNewBots: async (...args: unknown[]) => {
    calls.push({ name: 'setNewBots', args })
    const [, accountId, verbs] = args as [string, string, LinearVerb[]]
    const found = current?.accounts.find((each) => each.id === accountId) ?? account()
    const updated = { ...found, newBots: verbs }

    replaceAccount(updated)

    return updated
  },
  atlasConnectionNames: async (...args: unknown[]) => {
    calls.push({ name: 'connectionNames', args })
    const target = args[0] as { kind: string }

    return (names[target.kind] ?? []).map((row) => ({ ...row, number: 1 }))
  },
  atlasRenameConnection: async (...args: unknown[]) => {
    calls.push({ name: 'renameConnection', args })
    const [target, change] = args as [{ kind: string }, { id: string; name: string | null }]

    names = {
      ...names,
      [target.kind]: (names[target.kind] ?? []).map((row) =>
        row.id === change.id ? { ...row, displayName: change.name ?? 'Linear' } : row,
      ),
    }
    if (current) {
      current = {
        ...current,
        accounts: current.accounts.map((each) =>
          each.id.endsWith(`:${change.id}`) ? { ...each, name: change.name ?? 'Linear' } : each,
        ),
      }
    }
  },
  atlasStartPersonalCredential: async (...args: unknown[]) => {
    calls.push({ name: 'startPersonal', args })

    return { authorizeUrl: 'https://linear.app/oauth/authorize?ficticio=1', state: 's1' }
  },
  appOpenExternal: async (...args: unknown[]) => {
    calls.push({ name: 'open', args })
  },
  atlasStartLinearOAuth: async (...args: unknown[]) => {
    calls.push({ name: 'startWorkspace', args })

    return { ok: true }
  },
  atlasCancelLinearOAuth: async (...args: unknown[]) => {
    calls.push({ name: 'cancelWorkspace', args })
  },
  atlasDeletePersonalCredential: async (...args: unknown[]) => {
    calls.push({ name: 'deleteCredential', args })
    if (current) {
      current = {
        ...current,
        accounts: current.accounts.filter((each) => each.id !== `oauth:${String(args[2])}`),
      }
    }
  },
  atlasUnbindLinear: async (...args: unknown[]) => {
    calls.push({ name: 'unbindLinear', args })
    if (current) {
      current = {
        ...current,
        accounts: current.accounts.filter((each) => each.id !== `workspace:${String(args[1])}`),
      }
    }
  },
}

let releaseList: (() => void) | null = null

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))

async function render(
  initial: LinearStatus | null,
  options: {
    hold?: boolean
    role?: string
    error?: unknown
    names?: Record<string, NamedRow[]>
  } = {},
) {
  const { LinearScreen } = await import('./LinearPage')
  const { queryClient } = await import('../../lib/query/client')

  queryClient.clear()
  calls.length = 0
  current = initial
  listError = options.error ?? null
  role = options.role ?? 'ADMINISTRATOR'
  bots = [
    { sessionId: 'b1', title: 'Agenda' },
    { sessionId: 'b2', title: 'Vendas' },
  ]
  names = options.names ?? {}
  const originalList = windowApi.mexericaLinearList

  if (options.hold) {
    releaseList = null
    windowApi.mexericaLinearList = async (...args: unknown[]) => {
      calls.push({ name: 'list', args })
      await new Promise<void>((resolve) => {
        releaseList = resolve
      })

      return current
    }
  }
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(LinearScreen, {
        teamId: 'team',
        fallback: createElement('p', null, 'Legacy Linear page'),
      }),
    ),
  )
  if (!options.hold) await act(() => wait())
  const text = () => dom.document.body.textContent ?? ''
  const buttons = (label: string) =>
    [...dom.document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label)
  const button = (label: string) =>
    dom.document.querySelector(`button[aria-label="${label}"]`) as unknown as HTMLElement | null
  const click = async (element: unknown) => {
    assert.ok(element, 'element to click')
    await act(async () => {
      ;(element as HTMLElement).click()
      await wait()
    })
  }
  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set?.call(
        input,
        value,
      )
      input.dispatchEvent(
        new (globalThis.window as unknown as Window).Event('input', { bubbles: true }) as never,
      )
      await wait()
    })
  }
  const pressEnter = async (input: HTMLInputElement) => {
    await act(async () => {
      input.dispatchEvent(
        new (globalThis.window as unknown as Window).KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
        }) as never,
      )
      await wait()
    })
  }
  const keyInput = () =>
    dom.document.querySelector('input[type="password"]') as unknown as HTMLInputElement | null
  const switchByLabel = (label: string) =>
    dom.document.querySelector(
      `[role="switch"][aria-label="${label}"]`,
    ) as unknown as HTMLElement | null
  const checkboxByLabel = (label: string) =>
    dom.document.querySelector(
      `[role="checkbox"][aria-label="${label}"]`,
    ) as unknown as HTMLElement | null
  const release = async () => {
    await act(async () => {
      releaseList?.()
      await wait()
    })
  }
  const waitForText = async (needle: string, timeout = 2000) => {
    const started = Date.now()

    while (!text().includes(needle)) {
      if (Date.now() - started > timeout) throw new Error(`Waiting for text: ${needle}`)
      await act(async () => {
        await wait(10)
      })
    }
  }
  const refresh = async () => {
    await act(async () => {
      ;(globalThis.window as unknown as Window).dispatchEvent(
        new (globalThis.window as unknown as Window).Event('personal-credentials:changed'),
      )
      await wait()
    })
  }

  return {
    dom,
    text,
    buttons,
    button,
    click,
    type,
    pressEnter,
    keyInput,
    switchByLabel,
    checkboxByLabel,
    release,
    refresh,
    waitForText,
    unmount: async () => {
      windowApi.mexericaLinearList = originalList
      await act(() => root.unmount())
    },
  }
}

test('with no account, the page says how to connect and each door starts its own flow', async () => {
  const view = await render(status([]))

  assert.ok(view.text().includes('Choose how to connect'))
  assert.ok(!view.text().includes('Connected accounts'))
  assert.ok(!view.text().includes('No Linear account connected.'))
  assert.ok(view.text().includes('Sign in with Linear'))
  assert.ok(
    view
      .text()
      .includes('The simplest way. Opens the browser so you can sign in to your Linear account.'),
  )
  assert.ok(view.text().includes('Team workspace'))
  assert.ok(view.text().includes('Personal key'))
  assert.ok(view.text().includes('Open the Linear keys page.'))
  assert.ok(view.text().includes('It is under Settings › Security & access.'))
  assert.ok(
    view
      .text()
      .includes('Click New API key, give it a name (for example Mexerica) and copy the key.'),
  )
  assert.ok(view.text().includes('Paste the key here.'))
  assert.ok(view.text().includes('The key is kept on the server. The Agent never sees it.'))
  assert.ok(
    view
      .text()
      .includes(
        'Your Agents read, create, edit and comment on Linear issues for you, and never delete or archive them.',
      ),
  )
  assert.equal(view.buttons('Sign in')[0]?.className.includes('bg-action-primary'), true)
  await view.click(view.buttons('Open Linear')[0])
  assert.equal(
    calls.find(({ name }) => name === 'open')?.args[0],
    'https://linear.app/settings/account/security',
  )
  await view.click(view.buttons('Sign in')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'startPersonal')?.args, ['linear', undefined])
  assert.equal(
    calls.filter(({ name }) => name === 'open').at(-1)?.args[0],
    'https://linear.app/oauth/authorize?ficticio=1',
  )
  await view.click(view.buttons('Connect workspace')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'startWorkspace')?.args, ['team', undefined])
  await view.unmount()
})

test('a new sign-in account shows the success notice and hides the account legend', async () => {
  const view = await render(status([]))

  await view.click(view.buttons('Sign in')[0])
  current = status([oauthAccount()])
  await view.refresh()
  await view.waitForText('Linear 1')
  assert.ok(
    view
      .text()
      .includes(
        'Account connected. Your Agents can already use it; turn off below what you do not want.',
      ),
  )
  assert.equal(
    view.dom.document.querySelector('[role="status"] svg')?.classList.contains('text-success'),
    true,
  )
  assert.ok(!view.text().includes('Each account starts open to your Agents.'))
  assert.ok(view.text().includes('Personal account · Acme · ana@example.com'))
  assert.ok(view.text().includes('This account is only used when you talk directly to the Agent.'))
  await view.unmount()
})

test('pasting a personal key connects it with the detail, note and notice', async () => {
  const view = await render(status([]))
  const input = view.keyInput()

  assert.ok(input)
  await view.type(input, '  lin_api_ficticia_123  ')
  await view.click(view.buttons('Connect')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'connectKey')?.args, [
    'team',
    'lin_api_ficticia_123',
  ])
  await view.waitForText('Pessoal')
  assert.ok(
    view
      .text()
      .includes(
        'Account connected. Your Agents can already use it; turn off below what you do not want.',
      ),
  )
  assert.ok(view.text().includes('Personal account · Acme · ana@example.com · Key ending in X9z1'))
  assert.ok(!view.text().includes('••••'))
  assert.ok(!view.text().includes('Each account starts open to your Agents.'))
  assert.equal(view.keyInput(), null)
  await view.unmount()
})

test('typing a key makes Sign in secondary and Connect the primary action', async () => {
  const view = await render(status([]))

  assert.equal(view.buttons('Sign in')[0]?.className.includes('bg-action-primary'), true)
  assert.equal(view.buttons('Connect')[0]?.hasAttribute('disabled'), true)
  await view.type(view.keyInput()!, 'lin_api_')
  assert.equal(view.buttons('Sign in')[0]?.className.includes('bg-action-primary'), false)
  assert.equal(view.buttons('Connect')[0]?.className.includes('bg-action-primary'), true)
  assert.equal(view.buttons('Connect')[0]?.hasAttribute('disabled'), false)
  await view.type(view.keyInput()!, '')
  assert.equal(view.buttons('Sign in')[0]?.className.includes('bg-action-primary'), true)
  await view.unmount()
})

test('a key with the wrong prefix never reaches the server, and refused keys explain why', async () => {
  const view = await render(status([]))

  await view.type(view.keyInput()!, 'pat-colada')
  await view.click(view.buttons('Connect')[0])
  assert.equal(calls.filter(({ name }) => name === 'connectKey').length, 0)
  assert.deepEqual(calls.find(({ name }) => name === 'error')?.args, [
    'Could not connect Linear',
    'The Linear key starts with lin_api_.',
  ])
  assert.equal(view.keyInput()?.getAttribute('aria-invalid'), 'true')
  assert.ok(view.keyInput()?.className.includes('!border-warning'))
  await view.type(view.keyInput()!, 'lin_api_')
  assert.equal(view.keyInput()?.getAttribute('aria-invalid'), null)
  await view.type(view.keyInput()!, 'lin_api_invalida')
  await view.click(view.buttons('Connect')[0])
  assert.deepEqual(calls.filter(({ name }) => name === 'error').at(-1)?.args, [
    'Could not connect Linear',
    'Linear did not accept this key. Copy it again from Linear and paste it here.',
  ])
  assert.equal(view.keyInput()?.getAttribute('aria-invalid'), 'true')
  assert.ok(view.keyInput()?.className.includes('!border-warning'))
  await view.type(view.keyInput()!, 'lin_api_sem_cifra')
  assert.equal(view.keyInput()?.getAttribute('aria-invalid'), null)
  await view.click(view.buttons('Connect')[0])
  assert.deepEqual(calls.filter(({ name }) => name === 'error').at(-1)?.args, [
    'Could not connect Linear',
    'This server does not store Linear keys yet. Ask whoever runs it.',
  ])
  await view.unmount()
})

test('one Bot per row reads as a table with aligned action columns; off sends none and one action can be unchecked', async () => {
  const view = await render(status([account()]))
  const table = view.dom.document.querySelector('table')

  assert.ok(table)
  assert.deepEqual(
    [...table.querySelectorAll('thead th')]
      .map((header) => header.textContent?.trim())
      .filter((label) => label),
    ['Agent', 'Read', 'Create', 'Edit', 'Comment', 'Can use'],
  )
  const agenda = view.switchByLabel('Allow Agenda to use Acme')

  assert.ok(agenda)
  assert.equal(agenda.getAttribute('aria-checked'), 'true')
  assert.deepEqual(
    ['Read', 'Create', 'Edit', 'Comment'].map((action) =>
      view.checkboxByLabel(`${action} for Agenda`)?.getAttribute('aria-checked'),
    ),
    ['true', 'true', 'true', 'true'],
  )
  await view.click(agenda)
  assert.deepEqual(calls.find(({ name }) => name === 'setBot')?.args, [
    'team',
    account().id,
    'b1',
    [],
  ])
  assert.equal(
    view.switchByLabel('Allow Agenda to use Acme')?.getAttribute('aria-checked'),
    'false',
  )
  assert.equal(view.checkboxByLabel('Read for Agenda')?.getAttribute('aria-checked'), 'false')
  assert.notEqual(view.checkboxByLabel('Read for Agenda')?.getAttribute('aria-disabled'), 'true')
  assert.ok(view.text().includes('Cannot use'))
  await view.click(view.checkboxByLabel('Read for Agenda'))
  assert.deepEqual(calls.filter(({ name }) => name === 'setBot').at(-1)?.args, [
    'team',
    account().id,
    'b1',
    ['read'],
  ])
  assert.equal(view.switchByLabel('Allow Agenda to use Acme')?.getAttribute('aria-checked'), 'true')
  assert.equal(view.checkboxByLabel('Read for Agenda')?.getAttribute('aria-checked'), 'true')
  assert.equal(view.checkboxByLabel('Create for Agenda')?.getAttribute('aria-checked'), 'false')
  await view.click(view.checkboxByLabel('Comment for Vendas'))
  assert.deepEqual(calls.filter(({ name }) => name === 'setBot').at(-1)?.args, [
    'team',
    account().id,
    'b2',
    ['read', 'create', 'edit'],
  ])
  assert.equal(view.checkboxByLabel('Comment for Vendas')?.getAttribute('aria-checked'), 'false')
  await view.unmount()
})

test('a Bot with its own row keeps its actions even when new Bots start closed', async () => {
  const view = await render(
    status([account({ bots: [{ botId: 'b2', verbs: ['edit', 'comment'] }], newBots: [] })]),
  )

  assert.equal(
    view.switchByLabel('Allow Agenda to use Acme')?.getAttribute('aria-checked'),
    'false',
  )
  assert.equal(view.switchByLabel('Allow Vendas to use Acme')?.getAttribute('aria-checked'), 'true')
  assert.deepEqual(
    ['Read', 'Create', 'Edit', 'Comment'].map((action) =>
      view.checkboxByLabel(`${action} for Vendas`)?.getAttribute('aria-checked'),
    ),
    ['false', 'false', 'true', 'true'],
  )
  await view.unmount()
})

test('the new-Bots switch writes all four actions or none and says which in words', async () => {
  const view = await render(status([account()]))
  const switchNewBots = view.switchByLabel('Let new Agents use this account')

  assert.ok(switchNewBots)
  assert.equal(switchNewBots.getAttribute('aria-checked'), 'true')
  assert.ok(
    view.text().includes('An Agent created later already starts with: Read, Create, Edit, Comment'),
  )
  await view.click(switchNewBots)
  assert.deepEqual(calls.find(({ name }) => name === 'setNewBots')?.args, [
    'team',
    account().id,
    [],
  ])
  assert.equal(
    view.switchByLabel('Let new Agents use this account')?.getAttribute('aria-checked'),
    'false',
  )
  assert.ok(view.text().includes('An Agent created later starts without access to this account.'))
  await view.click(view.switchByLabel('Let new Agents use this account'))
  assert.deepEqual(calls.filter(({ name }) => name === 'setNewBots').at(-1)?.args, [
    'team',
    account().id,
    ALL,
  ])
  assert.ok(
    view.text().includes('An Agent created later already starts with: Read, Create, Edit, Comment'),
  )
  await view.unmount()
})

test('a server without the Linear page keeps the page it always had', async () => {
  const view = await render(null)

  assert.ok(view.text().includes('Legacy Linear page'))
  assert.ok(!view.text().includes('Sign in with Linear'))
  await view.unmount()
})

test('the page loads with a skeleton and a failed list shows a translated retry', async () => {
  const view = await render(status([]), { hold: true })

  assert.ok(view.text().includes('Loading…'))
  assert.ok(view.dom.document.querySelector('[role="status"] .animate-pulse'))
  await view.release()
  assert.ok(view.text().includes('Sign in with Linear'))
  await view.unmount()

  const failed = await render(null, { error: atlasError('linear_rate_limited') })

  assert.ok(failed.text().includes('Linear is busy right now. Try again in a moment.'))
  listError = null
  current = status([account()])
  await failed.click(failed.buttons('Retry')[0])
  await failed.waitForText('Acme')
  await failed.unmount()
})

test('a server without Linear turned on says who turns it on and shows no key field', async () => {
  const view = await render(status([], { enabled: false }))

  assert.ok(view.text().includes('An administrator needs to turn on Linear on this server.'))
  assert.equal(view.keyInput(), null)
  assert.ok(!view.text().includes('Connected accounts'))
  assert.ok(!view.text().includes('Choose how to connect'))
  await view.unmount()
})

test('a server with Linear on but no way to connect says what is missing', async () => {
  const view = await render(
    status([], { capabilities: { keys: false, oauth: false, workspace: false } }),
  )

  assert.ok(view.text().includes('Not available on this server yet'))
  assert.ok(
    view
      .text()
      .includes(
        'Ask a server administrator to turn on sign-in with Linear or secure storage for personal keys.',
      ),
  )
  assert.equal(view.keyInput(), null)
  assert.ok(!view.text().includes('Choose how to connect'))
  await view.unmount()
})

test('without browser sign-in the unavailable doors are hidden and the personal key moves to the top', async () => {
  const view = await render(status([], { capabilities: { oauth: false, workspace: false } }))

  assert.equal(view.buttons('Sign in').length, 0)
  assert.equal(view.buttons('Connect workspace').length, 0)
  assert.ok(!view.text().includes('Not available on this server yet'))
  assert.ok(view.text().includes('Connect with a personal key'))
  assert.ok(!view.text().includes('Choose how to connect'))
  assert.ok(!view.text().includes('Personal key'))
  assert.ok(view.text().includes('The key is kept on the server. The Agent never sees it.'))
  assert.ok(view.keyInput())
  const text = view.text()

  assert.ok(
    text.indexOf('Connect with a personal key') < text.indexOf('The key is kept on the server.'),
  )
  await view.unmount()

  const noWorkspace = await render(status([], { capabilities: { workspace: false } }))

  assert.equal(noWorkspace.buttons('Connect workspace').length, 0)
  assert.ok(noWorkspace.buttons('Sign in').length === 1)
  assert.ok(noWorkspace.text().includes('Choose how to connect'))
  assert.ok(noWorkspace.text().includes('Personal key'))
  await noWorkspace.unmount()

  const member = await render(status([], { capabilities: { workspace: true } }), {
    role: 'MEMBER',
  })

  assert.ok(member.text().includes('Ask the team administrator.'))
  assert.equal(member.buttons('Connect workspace').length, 0)
  assert.equal(member.buttons('Sign in')[0]?.hasAttribute('disabled'), false)
  await member.unmount()
})

test('a server that cannot tell Bots apart hides the Bot list and the new-Bots switch', async () => {
  const view = await render(status([account()], { capabilities: { grants: false } }))

  assert.ok(!view.text().includes('Agents that can use this account'))
  assert.equal(view.switchByLabel('Let new Agents use this account'), null)
  assert.ok(view.text().includes('This account is only used when you talk directly to the Agent.'))
  assert.equal(view.button('Rename Acme') !== null, true)
  assert.equal(view.button('Disconnect Acme') !== null, true)
  await view.unmount()
})

test('the card detail starts with the account type and renames a key account', async () => {
  const view = await render(status([account()]))

  assert.ok(view.text().includes('Personal account · ana@example.com · Key ending in X9z1'))
  assert.ok(!view.text().includes('Personal account · Acme ·'))
  await view.click(view.button('Rename Acme'))
  const input = view.dom.document.querySelector(
    'input[aria-label="Connection name"]',
  ) as unknown as HTMLInputElement

  assert.ok(input)
  await view.type(input, 'Acme Nova')
  await view.pressEnter(input)
  assert.deepEqual(calls.find(({ name }) => name === 'renameKey')?.args, [
    'team',
    KEY_ID,
    'Acme Nova',
  ])
  await view.waitForText('Acme Nova')
  await view.unmount()
})

test('workspace detail shows the team type and has no personal-account line', async () => {
  const view = await render(
    status([workspaceAccount({ name: 'Equipe', organization: { name: 'Acme', urlKey: 'acme' } })]),
  )

  assert.ok(view.text().includes('Team account · Acme'))
  assert.ok(!view.text().includes('Personal account'))
  assert.ok(!view.text().includes('This account is only used when you talk directly to the Agent.'))
  await view.unmount()
})

test('renaming and disconnecting sign-in and workspace accounts reuse the existing routes', async () => {
  const view = await render(status([oauthAccount(), workspaceAccount()]), {
    names: {
      personal: [
        { id: 'cred1', displayName: 'Linear pessoal', name: null, revision: 1, editable: true },
      ],
      team: [
        { id: 'bind1', displayName: 'Linear equipe', name: null, revision: 1, editable: true },
      ],
    },
  })

  await view.waitForText('Linear pessoal')
  await view.waitForText('Personal account · Acme · ana@example.com')
  assert.equal(
    view.text().split('This account is only used when you talk directly to the Agent.').length - 1,
    1,
  )
  await view.click(view.button('Rename Linear pessoal'))
  const personalInput = view.dom.document.querySelector(
    'input[aria-label="Connection name"]',
  ) as unknown as HTMLInputElement

  assert.ok(personalInput)
  await view.type(personalInput, 'Trabalho')
  await view.pressEnter(personalInput)
  assert.deepEqual(calls.find(({ name }) => name === 'renameConnection')?.args, [
    { kind: 'personal', service: 'linear' },
    { id: 'cred1', name: 'Trabalho', revision: 1 },
  ])
  await view.click(view.button('Rename Trabalho'))
  const cleared = view.dom.document.querySelector(
    'input[aria-label="Connection name"]',
  ) as unknown as HTMLInputElement

  assert.ok(cleared)
  await view.type(cleared, '')
  await view.pressEnter(cleared)
  assert.deepEqual(calls.filter(({ name }) => name === 'renameConnection').at(-1)?.args, [
    { kind: 'personal', service: 'linear' },
    { id: 'cred1', name: null, revision: 1 },
  ])
  await view.click(view.button('Rename Linear equipe'))
  const teamInput = view.dom.document.querySelector(
    'input[aria-label="Connection name"]',
  ) as unknown as HTMLInputElement

  assert.ok(teamInput)
  await view.type(teamInput, 'Equipe')
  await view.pressEnter(teamInput)
  assert.deepEqual(calls.filter(({ name }) => name === 'renameConnection').at(-1)?.args, [
    { kind: 'team', teamId: 'team', service: 'linear', space: 'team' },
    { id: 'bind1', name: 'Equipe', revision: 1 },
  ])
  await view.unmount()
})

test('each account source disconnects through its own route after asking first', async () => {
  const keyView = await render(status([account()]))

  await keyView.click(keyView.button('Disconnect Acme'))
  assert.ok(keyView.text().includes('The key still exists in Linear until you delete it there.'))
  assert.equal(calls.filter(({ name }) => name === 'disconnectKey').length, 0)
  await keyView.click(keyView.buttons('Disconnect').at(-1))
  assert.deepEqual(calls.find(({ name }) => name === 'disconnectKey')?.args, ['team', KEY_ID])
  assert.deepEqual(calls.find(({ name }) => name === 'success')?.args, ['Acme disconnected'])
  await keyView.unmount()

  const oauthView = await render(status([oauthAccount()]))

  await oauthView.click(oauthView.button('Disconnect Linear 1'))
  assert.ok(oauthView.text().includes('Your other Linear accounts stay connected.'))
  await oauthView.click(oauthView.buttons('Disconnect').at(-1))
  assert.deepEqual(calls.find(({ name }) => name === 'deleteCredential')?.args, [
    'linear',
    undefined,
    'cred1',
  ])
  await oauthView.unmount()

  const workspaceView = await render(status([workspaceAccount()]))

  await workspaceView.click(workspaceView.button('Disconnect Linear equipe'))
  await workspaceView.click(workspaceView.buttons('Disconnect').at(-1))
  assert.deepEqual(calls.find(({ name }) => name === 'unbindLinear')?.args, ['team', 'bind1'])
  await workspaceView.unmount()
})

test('without permission to manage an account, rename and disconnect are hidden', async () => {
  const view = await render(status([account({ canManage: false })]))

  assert.equal(view.button('Rename Acme'), null)
  assert.equal(view.button('Disconnect Acme'), null)
  assert.equal(view.switchByLabel('Allow Agenda to use Acme')?.getAttribute('aria-checked'), 'true')
  await view.unmount()
})

test('ten accounts reach the limit and stop another from being added', async () => {
  const accounts = Array.from({ length: 10 }, (_, index) =>
    account({
      id: `key:${String(index).padStart(24, 'a').slice(0, 24)}`,
      name: `Conta ${index + 1}`,
    }),
  )
  const view = await render(status(accounts))

  assert.ok(view.text().includes('You reached the limit of 10 Linear accounts.'))
  assert.equal(view.buttons('Connect another account')[0]?.hasAttribute('disabled'), true)
  assert.equal(view.buttons('Connect another account').length, 1)
  await view.unmount()
})

test('connecting another account opens the doors and adds the new account to the list', async () => {
  const view = await render(status([account({ id: 'key:aaaaaaaaaaaaaaaaaaaaaaaa', name: 'Acme' })]))

  assert.ok(view.text().includes('Each account starts open to your Agents.'))
  await view.click(view.buttons('Connect another account')[0])
  assert.ok(view.text().includes('Sign in with Linear'))
  assert.ok(view.text().includes('Personal key'))
  await view.type(view.keyInput()!, 'lin_api_outra')
  await view.click(view.buttons('Connect')[0])
  await view.waitForText('Pessoal')
  assert.ok(view.text().includes('Acme'))
  assert.equal(view.keyInput(), null)
  await view.unmount()
})
