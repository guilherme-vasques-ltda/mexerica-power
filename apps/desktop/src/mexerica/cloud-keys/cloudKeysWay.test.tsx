import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ask = {
  cloudMachineId: uuid(1),
  askedAt: '2027-01-01T00:00:00.000Z',
  publicKey: `${'A'.repeat(43)}=`,
  projectId: uuid(2),
  projectName: 'Loja Aurora',
  taskTitle: 'Corrigir o pedido',
  items: [
    { id: uuid(3), name: 'LOJA_API_KEY', updatedAt: '2027-01-01T00:00:00.000Z' },
    { id: uuid(4), name: 'MEU_TOKEN', updatedAt: '2027-01-01T00:00:00.000Z' },
  ],
}

let state = 'enrolled'
let refuse = false
let given: [string, unknown, boolean][] = []
let set: (string[] | null)[] = []
let until: string | null = null

Object.assign(dom, {
  api: {
    vaultStatus: () =>
      Promise.resolve({
        thisDeviceId: state === 'none' ? null : 'mac',
        devices: [{ id: 'mac', name: 'Mac', state, computer: false, fingerprint: 'f' }],
      }),
    cloudKeysGive: (team: string, value: unknown, byItself: boolean) => {
      given.push([team, value, byItself])

      return refuse ? Promise.reject(new Error('Refused')) : Promise.resolve({ given: true })
    },
    cloudKeysAuto: () =>
      Promise.resolve({ until, names: until ? ['LOJA_API_KEY'] : [], releases: [] }),
    cloudKeysSetAuto: (_project: string, names: string[] | null) => {
      set.push(names)
      until = names ? '2027-02-01T00:00:00.000Z' : null

      return Promise.resolve({ until, names: names ?? [], releases: [] })
    },
  },
})

const { QueryClientProvider } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { ConnectCardContext } = await import('../../components/agent/panel/connectCardContext')
const { DecisionToolPart } = await import('../../components/agent/panel/ConnectCard')
const { questionPart } = await import('../../components/agent/panel/openQuestionParts')
const { requestQuestion } = await import('../../components/agent/panel/replyTarget')
const { CloudKeysAuto } = await import('./CloudKeysAuto')
const { useCloudKeysAuto } = await import('./useCloudKeysAuto')

const request = (id: string) => ({
  id,
  category: 'risk_tradeoff',
  question: 'Release the keys for this job?',
  body: 'Open Mexerica on a device of yours.',
  options: ['Continue without keys'],
  cloudKeys: ask,
  askedAt: '2027-01-01T00:00:00.000Z',
  status: 'open' as const,
})

async function show(element: ReturnType<typeof createElement>) {
  queryClient.clear()
  const host = document.createElement('div')

  document.body.replaceChildren(host)
  const root = createRoot(host)
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

  await act(async () =>
    root.render(
      createElement(
        CurrentUserContext.Provider,
        { value: { id: 'ana', name: 'Ana' } as never },
        createElement(QueryClientProvider, { client: queryClient }, element),
      ),
    ),
  )
  await settle()

  return {
    text: () => host.textContent ?? '',
    press: async (name: string) => {
      const button = [...host.querySelectorAll('button')].find(
        (one) => one.textContent === name || one.getAttribute('aria-label') === name,
      )

      assert.ok(button, name)
      await act(async () => button.click())
      await settle()
    },
  }
}

/** As a conversation draws an open request, from the record alone. */
function card(answers: unknown[] = []) {
  const question = requestQuestion(request('cloud-keys-1'))

  return show(
    createElement(
      ConnectCardContext.Provider,
      {
        value: {
          send: () => undefined,
          answer: (answer) => void answers.push(answer),
          openQuestions: [question],
        },
      },
      createElement(DecisionToolPart, {
        part: questionPart(question),
        now: 0,
        teamId: 'team',
        canReply: true,
      }),
    ),
  )
}

beforeEach(() => {
  state = 'enrolled'
  refuse = false
  given = []
  set = []
  until = null
})

test('says the project, the job and the names, and gives exactly what was asked', async () => {
  const page = await card()

  for (const shown of ['Loja Aurora', 'Corrigir o pedido', 'LOJA_API_KEY', 'MEU_TOKEN'])
    assert.ok(page.text().includes(shown), shown)
  await page.press('Release 2 keys')
  assert.deepEqual(given, [['team', ask, false]])
})

test('a refusal is said on the card, which can be tried again', async () => {
  refuse = true
  const page = await card()

  await page.press('Release 2 keys')
  assert.ok(page.text().includes('Refused'))
  refuse = false
  await page.press('Release 2 keys')
  assert.equal(given.length, 2)
})

test('going on without sends the one answer the server gave', async () => {
  const answers: unknown[] = []
  const page = await card(answers)

  await page.press('Continue without keys')
  assert.deepEqual(answers, [{ choices: ['Continue without keys'] }])
  assert.deepEqual(given, [])
})

test.each(['none', 'pending'])('a device that is %s in the Vault only waits', async (now) => {
  state = now
  const page = await card()

  assert.ok(page.text().includes('Waiting for a device of yours'))
  assert.ok(!page.text().includes('Release 2 keys'))
})

test('on its own comes off, and turns on for the names on the page', async () => {
  const page = await show(
    createElement(CloudKeysAuto, { userId: 'ana', projectId: uuid(2), names: ['LOJA_API_KEY'] }),
  )

  assert.ok(page.text().includes('without you noticing'))
  assert.ok(!page.text().includes('Only on this computer'))
  await page.press('Release on its own in this project')
  assert.deepEqual(set, [['LOJA_API_KEY']])
  assert.ok(page.text().includes('Only on this computer'))
  await page.press('Release on its own in this project')
  assert.deepEqual(set[1], null)
})

test('a key added later is said to be asked for still', async () => {
  until = '2027-02-01T00:00:00.000Z'
  const page = await show(
    createElement(CloudKeysAuto, {
      userId: 'ana',
      projectId: uuid(2),
      names: ['LOJA_API_KEY', 'NOVA'],
    }),
  )

  assert.ok(page.text().includes('It still asks for: NOVA.'))
})

test('each request of the person’s own is tried by itself once', async () => {
  const rows = [
    { canManage: true, inputRequests: [request('auto-1')] },
    { canManage: false, inputRequests: [request('auto-2')] },
  ]
  const Listing = ({ listing }: { listing: typeof rows }) => {
    useCloudKeysAuto('team', listing)

    return null
  }

  await show(createElement(Listing, { listing: rows }))
  await show(createElement(Listing, { listing: [...rows] }))
  assert.deepEqual(given, [['team', ask, true]])
})
