// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { AgentCredentialSelection } from '../../api'

const saved: { sessionId: string; teamId?: string; credentialAccess: AgentCredentialSelection }[] =
  []
let refreshes = 0
const announced: { sessionId: string; credentialAccess: AgentCredentialSelection }[] = []
let options: unknown = {}
let optionsLoad: (() => Promise<unknown>) | undefined
let conversation: unknown = { credentialAccess: {} }
const slots: unknown[] = []
let cursor = 0

mock.module('../../api.ts', {
  namedExports: {
    api: {
      agentGetCredentialOptions: async () => (optionsLoad ? optionsLoad() : options),
      agentGetConversation: async () => conversation,
      agentUpdateConversationCredentials: async (args: (typeof saved)[number]) => {
        saved.push(args)

        return { options: {}, credentialAccess: args.credentialAccess }
      },
    },
  },
})
mock.module('../../lib/inputRequestRefresh.ts', {
  namedExports: {
    refreshInputRequests: () => {
      refreshes += 1
    },
  },
})
mock.module('../../lib/savedCredentialSelection.ts', {
  namedExports: {
    announceSavedSelection: (selection: (typeof announced)[number]) => announced.push(selection),
  },
})
// Nothing is listed or kept from an earlier chat: the hook starts empty and loads.
// Only a Task read ahead is kept, to see what saving does to it.
const tasks = new Map<string, unknown>()
const taskKey = (key: readonly unknown[]) => (key.includes('task') ? JSON.stringify(key) : '')

mock.module('../../lib/query/client.ts', {
  namedExports: {
    queryClient: {
      getQueryData: (key: readonly unknown[]) => tasks.get(taskKey(key)),
      setQueryData: (key: readonly unknown[], value: unknown) => {
        if (taskKey(key)) tasks.set(taskKey(key), value)
      },
    },
  },
})
const PERSONAL_CREDENTIALS_CHANGED = 'personal-credentials:changed'

mock.module('../../views/settings/personalCredentials.ts', {
  namedExports: { PERSONAL_CREDENTIALS_CHANGED },
})
mock.module('../ui/toast.ts', { namedExports: { toast: { apiError: () => {} } } })
mock.module('../../i18n/index.ts', { namedExports: { t: (text: string) => text } })
mock.module('react', {
  namedExports: {
    useState: (initial: unknown) => {
      const index = cursor++

      if (!(index in slots)) slots[index] = initial

      return [
        slots[index],
        (next: unknown) => {
          slots[index] =
            typeof next === 'function' ? (next as (v: unknown) => unknown)(slots[index]) : next
        },
      ]
    },
    useRef: (initial: unknown) => {
      const index = cursor++

      slots[index] ??= { current: initial }

      return slots[index]
    },
    useCallback: (callback: unknown) => callback,
    useEffect: (effect: () => void) => {
      effect()
    },
  },
})

Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() })

const { useBotCredentials } = await import('./useBotCredentials.ts')
const { emptyCredentialAccess } = await import('../agent/panel/credentialAccess.ts')
const { queryKeys } = await import('../../lib/query/keys.ts')
const settle = () => new Promise((resolve) => setImmediate(resolve))

function render(botId = 'asking-session') {
  cursor = 0

  // eslint-disable-next-line react-hooks/rules-of-hooks -- Test harness drives the hook's lifecycle.
  return useBotCredentials('team', botId)
}

test("choosing a credential saves the asking conversation's selection and reloads its questions", async () => {
  render()
  await settle()
  const control = render()

  assert.ok(control)
  const next = { ...emptyCredentialAccess(), personalCredentialIds: ['github' as const] }

  control.onChange(next)
  await settle()
  assert.deepEqual(
    saved.map(({ sessionId, teamId }) => ({ sessionId, teamId })),
    [{ sessionId: 'asking-session', teamId: 'team' }],
  )
  assert.deepEqual(saved[0]?.credentialAccess.personalCredentialIds, ['github'])
  // The server answers the question this selection satisfies; the card leaves on that reload.
  assert.equal(refreshes, 1)
})

// #4022: "Use in task" in the Inbox, then the Task still showed Gmail unselected.
test('a saved selection reaches the Task: its open tab and its copy read ahead', async () => {
  const key = JSON.stringify(queryKeys.task('team', 'asking-session'))

  tasks.set(key, { sessionId: 'asking-session', credentialAccess: emptyCredentialAccess() })
  render()
  await settle()
  const next = { ...emptyCredentialAccess(), personalCredentialIds: ['gmail' as const] }

  render()?.onChange(next)
  await settle()
  const last = announced.at(-1)

  assert.equal(last?.sessionId, 'asking-session')
  assert.deepEqual(last?.credentialAccess.personalCredentialIds, ['gmail'])
  const copy = tasks.get(key) as { credentialAccess: AgentCredentialSelection }

  assert.deepEqual(copy.credentialAccess.personalCredentialIds, ['gmail'])
})

// #3259: a Bot made with "+" stored nothing, and its picker showed every computer
// selected while the Bot ran with none.
test('a Bot with nothing stored shows no computers selected, and is asked to choose', async () => {
  options = {
    devices: [{ deviceId: 'mac-mini', label: 'Mac mini', platform: 'darwin', available: true }],
  }
  conversation = { credentialAccess: null }
  render('bot-with-nothing-stored')
  await settle()
  const control = render('bot-with-nothing-stored')

  assert.deepEqual(control?.value.deviceIds, [])
  assert.equal(control?.unset, true)
})

// MEP-26: Gmail connected in Connectors while the Bot's chat stayed open; its
// Connect card kept the options it loaded first and showed "Not connected".
test('a personal credential connected while the chat is open reaches its Connect card', async () => {
  options = { personalCredentials: [] }
  conversation = { credentialAccess: {} }
  render('open-chat')
  await settle()

  options = { personalCredentials: [{ id: 'gmail-1', provider: 'gmail', login: 'member' }] }
  window.dispatchEvent(new Event(PERSONAL_CREDENTIALS_CHANGED))
  await settle()

  assert.deepEqual(
    render('open-chat')?.options.personalCredentials.map(({ provider }) => provider),
    ['gmail'],
  )
})

test('an older options load that answers last does not undo a newer one', async () => {
  let answerFirst: ((value: unknown) => void) | undefined

  optionsLoad = () =>
    new Promise((resolve) => {
      answerFirst = resolve
    })
  render('slow-chat')
  optionsLoad = undefined

  options = { personalCredentials: [{ id: 'gmail-1', provider: 'gmail', login: 'member' }] }
  window.dispatchEvent(new Event(PERSONAL_CREDENTIALS_CHANGED))
  await settle()
  answerFirst?.({ personalCredentials: [] })
  await settle()

  assert.deepEqual(
    render('slow-chat')?.options.personalCredentials.map(({ provider }) => provider),
    ['gmail'],
  )
})
