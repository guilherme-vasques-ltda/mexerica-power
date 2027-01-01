// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'

let moveCalls = 0
let checks = 0
let notice: string | undefined
let checkResult: unknown = { computer: null, losing: [], canGrant: false }
let moveError: unknown
const moveResult: unknown = {
  runtimeId: 'next',
  runtimeLabel: 'Next runtime',
  agentRuntime: 'codex',
}
const moveArgs: unknown[][] = []
const toastErrors: { title: unknown; description: unknown }[] = []
const slots: unknown[] = []
let cursor = 0
const runtime = {
  id: 'next',
  label: 'Next runtime',
  provider: 'codex',
  kind: 'local',
  status: 'active',
}
const managed = { ...runtime, id: 'managed', kind: 'managed' }
const source = {
  ...runtime,
  id: 'old',
  label: 'Codex on Notebook da Ana',
  local: { ownerUserId: 'owner', deviceId: 'ana', deviceLabel: 'Notebook da Ana', signedIn: true },
}
const embedded = {
  ...runtime,
  id: 'local_owner_desktop_mexerica-engine_profile',
  provider: 'mexerica-engine',
}
const otherEmbedded = { ...embedded, id: 'local_owner_desktop_mexerica-engine_other' }

mock.module('react', () => ({
  createContext: () => ({ Provider: ({ children }: { children: unknown }) => children }),
  createElement: (type: unknown, props?: unknown) => ({ type, props }),
  forwardRef: (render: unknown) => render,
  useContext: () => {},
  useMemo: (fn: () => unknown) => fn(),
  useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get(),
  useCallback: (fn: unknown) => fn,
  useEffect: () => {},
  useLayoutEffect: (run: () => void) => run(),
  useRef: (value: unknown) => {
    const i = cursor++

    slots[i] ??= { current: value }

    return slots[i]
  },
  useState: (value: unknown) => {
    const i = cursor++

    if (!(i in slots)) slots[i] = value

    return [
      slots[i],
      (next: unknown) => {
        slots[i] = next
      },
    ]
  },
}))
mock.module('../../../api', () => ({
  api: {
    agentMoveConversationRuntime: async (...args: unknown[]) => {
      moveCalls++
      moveArgs.push(args)
      if (moveError) throw moveError

      return moveResult
    },
    agentGetConversation: async () => ({}),
    agentCheckConversationMove: async () => {
      checks++

      return checkResult
    },
    agentGetConversationMoveFiles: async () => {},
    agentRetryConversationMoveFiles: async () => {},
  },
}))
mock.module('../../../api/errors', () => ({
  isRouteNotFound: () => false,
  decideErrorToast: () => ({ action: 'show' }),
  parseAtlasError: (e: unknown) => {
    const raw = e instanceof Error ? e.message : String(e)
    const idx = raw.indexOf('__ATLAS_API_ERROR__')

    if (idx === -1) return { message: raw }

    return JSON.parse(raw.slice(idx + '__ATLAS_API_ERROR__'.length))
  },
}))
mock.module('../../../i18n/index.ts', () => ({
  locale: 'en',
  t: (text: string, vars?: Record<string, string | number>) =>
    vars ? text.replace(/\{(\w+)\}/g, (match, key: string) => String(vars[key] ?? match)) : text,
}))
// The untouched-topic change has its own tests (useTopicRepick.test.tsx).
mock.module('../../../mexerica/bot-topics/useTopicRepick', () => ({
  useTopicRepick: () => {},
}))
let avatar: string | undefined
const chosen: unknown[] = []

mock.module('../../../lib/agentAvatarChoices.ts', () => ({ agentAvatarPick: () => avatar }))
mock.module('../../../mexerica/engine/chooseEngineModel', () => ({
  chooseEngineModel: async (input: unknown) => void chosen.push(input),
}))
mock.module('../../../hooks/useRuntimeInstances', () => ({
  useRuntimeInstances: () => ({
    instances: [runtime, embedded, otherEmbedded],
    loading: false,
    error: null,
  }),
}))
mock.module('../../../hooks/useAccountLabelledInstances', () => ({
  useAccountLabelledInstances: (instances: unknown[]) => instances,
}))
mock.module('../../../lib/localAgentSharing', () => ({
  localAgentMoveWarning: () => {},
  moveNotice: () => notice,
}))
mock.module('../../ui/toast', () => ({
  toast: {
    error: (title: unknown, description?: unknown) => {
      toastErrors.push({ title, description })
    },
    success: () => {},
    apiError: (title: unknown, description?: unknown) => {
      toastErrors.push({ title, description })
    },
  },
}))

const { useConversationRuntimeControl, useSessionRuntimeControl } =
  await import('./conversationRuntimeControl')
const patches: unknown[] = []
const base = {
  teamId: 'team',
  currentUser: { id: 'owner' },
  isTeamAdmin: false,
  runtimeInstances: [runtime, managed],
  runtimeInstancesLoading: false,
  runtimeInstancesError: null,
  runtimeQuotas: new Map(),
  refreshHistory: async () => {},
  update: (patch: unknown) => patches.push(patch),
  activeTab: {
    id: 'bot-task',
    sessionId: 'bot-task',
    runtimeId: 'old',
    agentRuntime: 'codex',
    foreign: false,
  },
}

function render(overrides = {}) {
  cursor = 0

  // eslint-disable-next-line react-hooks/rules-of-hooks -- Minimal hook harness preserves state between renders.
  return useSessionRuntimeControl({ ...base, ...overrides } as never)
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test('an existing direct Bot uses its registered embedded profile even when new Tasks cannot pick it', () => {
  cursor = 0
  const { runtimeControl } = useConversationRuntimeControl({
    ...base,
    activeTab: { ...base.activeTab, runtimeId: embedded.id, agentRuntime: embedded.provider },
  } as never)

  expect(runtimeControl?.unavailable).toBe(false)
  expect(runtimeControl?.value?.id).toBe(embedded.id)
  expect(runtimeControl?.options).toEqual([runtime, embedded])
  expect(runtimeControl?.onSelect).toBeUndefined()
})

test('ordinary moves cannot enter or leave an embedded Bot binding', async () => {
  const engine = { ...runtime, id: 'embedded', provider: 'mexerica-engine' }
  const list = { runtimeInstances: [runtime, engine] }
  const before = [checks, moveCalls]
  const ordinary = render(list)

  expect(ordinary?.options).toEqual([runtime])
  ordinary?.onSelect?.(engine.id)
  await settle()
  expect([checks, moveCalls]).toEqual(before)
  const current = render({
    ...list,
    activeTab: { ...base.activeTab, runtimeId: engine.id, agentRuntime: engine.provider },
  })

  expect(current?.value?.provider).toBe(engine.provider)
  expect(current?.selectDisabled).toBe(false)
  expect(current?.onSelect).toBeUndefined()
  expect(current?.confirm).toBeUndefined()
  expect(
    render({ activeTab: { ...base.activeTab, agentRuntime: engine.provider } })?.onSelect,
  ).toBeUndefined()
})

test('an Agent whose model is gone may choose the built-in AI of its computer, its owner alone', async () => {
  const local = { ownerUserId: 'owner', deviceId: 'desk', deviceLabel: 'Desk' }
  const gone = { ...runtime, id: 'pi', provider: 'pi', local: { ...local, modelOff: true } }
  const here = { ...embedded, local }
  const list = {
    runtimeInstances: [
      gone,
      runtime,
      here,
      { ...otherEmbedded, local: { ...local, deviceId: 'x' } },
    ],
    activeTab: { ...base.activeTab, runtimeId: 'pi', agentRuntime: 'pi' },
  }

  expect(render(list)?.options).toEqual([gone, runtime] as never)
  avatar = 'codaba'
  try {
    const control = render(list)

    expect(control?.options).toEqual([gone, runtime, here] as never)
    await control?.onSelect?.(here.id)
    expect(chosen).toEqual([{ teamId: 'team', sessionId: 'bot-task', from: 'pi', target: here }])
    expect(
      render({ ...list, activeTab: { ...list.activeTab, foreign: true } })?.onSelect,
    ).toBeUndefined()
  } finally {
    avatar = undefined
  }
})

test('Bot and Task runtime controls preserve access, confirmation, and move deduplication', async () => {
  globalThis.window = new EventTarget() as never
  expect(render({ activeTab: null })).toBeUndefined()
  expect(render({ activeTab: { ...base.activeTab, readOnly: true } })).toBeUndefined()
  // A running turn does not block a move: the server stops it as Stop does (#4619).
  expect(render({ activeTab: { ...base.activeTab, streaming: true } })?.selectDisabled).toBe(false)
  // Only the owner can move a conversation, whoever else manages it.
  for (const canManage of [false, true])
    expect(
      render({ activeTab: { ...base.activeTab, foreign: true, canManage } })?.onSelect,
    ).toBeUndefined()
  // A Bot's topic stays where it was made, its connection and model fixed.
  expect(
    render({ activeTab: { ...base.activeTab, botTopicOf: 'bot-1' } })?.onSelect,
  ).toBeUndefined()

  notice = 'This moves the task to another computer'
  render()?.onSelect?.('next')
  await settle()
  expect(checks).toBe(1)
  expect(moveCalls).toBe(0)
  const confirmation = render()?.confirm

  expect(confirmation?.description).toBe(
    'The conversation history moves to Next runtime. ' + notice,
  )
  confirmation?.onConfirm()
  confirmation?.onConfirm()
  await settle()
  expect(moveCalls).toBe(1)
  expect(patches).toContainEqual(
    expect.objectContaining({ runtimeId: 'next', agentRuntime: 'codex' }),
  )
})

test('files that go along move without asking, and an old server keeps its move untouched', async () => {
  globalThis.window = new EventTarget() as never
  slots.length = 0
  notice = undefined
  moveArgs.length = 0
  checkResult = { computer: null, losing: [], canGrant: false }

  render({ runtimeInstances: [source, runtime, managed] })?.onSelect?.('next', 'owner')
  await settle()
  expect(moveArgs).toHaveLength(1)
  expect(moveArgs[0]?.[4]).toBeUndefined()

  checkResult = {
    computer: null,
    losing: [],
    canGrant: false,
    files: { count: 2, bytes: 3_400_000 },
    filesDestination: 'ok',
  }
  render({ runtimeInstances: [source, runtime, managed] })?.onSelect?.('next', 'owner')
  await settle()
  expect(render({ runtimeInstances: [source, runtime, managed] })?.confirm).toBeUndefined()
  expect(moveArgs).toHaveLength(2)
  expect(moveArgs[1]?.[4]).toBe(true)
  // A server that never said it takes them gets neither `whenIdle` nor `undo`.
  expect(moveArgs[1]).toHaveLength(6)
  expect(moveArgs[1]?.[5]).toBeUndefined()
})

test('files that stay behind keep the conversation moving under Move without files', async () => {
  globalThis.window = new EventTarget() as never
  slots.length = 0
  notice = undefined
  moveArgs.length = 0

  const storage = {
    getItem: () => 'off',
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    get length() {
      return 0
    },
  }

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: storage,
  })
  checkResult = {
    computer: null,
    losing: [],
    canGrant: false,
    files: { count: 2, bytes: 3_400_000 },
    filesDestination: 'ok',
  }
  render({ runtimeInstances: [source, runtime, managed] })?.onSelect?.('next', 'owner')
  await settle()
  let confirmation = render({ runtimeInstances: [source, runtime, managed] })?.confirm

  expect(confirmation?.confirmLabel).toBe('Move without files')
  expect(confirmation?.icon).toBeUndefined()
  expect(confirmation?.description).toBe(
    'The conversation history moves to Next runtime. Only the conversation moves; its files do not go along.',
  )

  slots.length = 0
  checkResult = {
    computer: null,
    losing: [],
    canGrant: false,
    files: { count: 620, bytes: 240_000_000, overLimit: 'files' },
    filesDestination: 'ok',
  }
  render({ runtimeInstances: [source, runtime, managed] })?.onSelect?.('next', 'owner')
  await settle()
  confirmation = render({ runtimeInstances: [source, runtime, managed] })?.confirm

  expect(confirmation?.confirmLabel).toBe('Move without files')
  expect(confirmation?.icon).toBeUndefined()
  expect(confirmation?.description).toBe(
    'The conversation history moves to Next runtime. This conversation has 620 files (240 MB), over the limit of 500 files or 200 MB. Only the conversation moves; its files do not go along.',
  )
  confirmation?.onConfirm()
  await settle()
  expect(moveArgs).toHaveLength(1)
  expect(moveArgs[0]?.[4]).toBeUndefined()
})

test('a file copy refusal says the conversation stayed and why', async () => {
  globalThis.window = new EventTarget() as never
  slots.length = 0
  notice = undefined
  checkResult = { computer: null, losing: [], canGrant: false }
  moveError = new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({
      code: 'conversation_files_over_limit',
      message: 'Too large.',
    })}`,
  )
  toastErrors.length = 0

  render({ runtimeInstances: [source, runtime, managed] })?.onSelect?.('next', 'owner')
  await settle()
  expect(toastErrors).toHaveLength(1)
  expect(toastErrors[0]?.title).toBe('Could not move this task')
  expect(toastErrors[0]?.description).toBe(
    "The conversation stayed on Notebook da Ana. This conversation's files are over the limit to move. Only the conversation moves; its files do not go along.",
  )
  moveError = undefined
})

const servicesCheck = (revision: string, state = 'unavailable') => ({
  computer: null,
  losing: [],
  canGrant: false,
  services: {
    revision,
    items: [{ kind: 'connection', key: 'composio:agenda', name: 'Agenda da loja', state }],
  },
})
const openServices = async (check: unknown) => {
  globalThis.window = new EventTarget() as never
  slots.length = 0
  notice = undefined
  moveArgs.length = 0
  moveError = undefined
  checkResult = check
  render()?.onSelect?.('next')
  await settle()
}

test('a service lost on the destination asks first, and everything working asks nothing', async () => {
  await openServices(servicesCheck('one', 'available'))
  expect(moveArgs).toHaveLength(1)
  await openServices(servicesCheck('one'))
  expect(moveArgs).toHaveLength(0)
  expect(render()?.confirm?.details).toBeDefined()
  await render()?.confirm?.onConfirm()
  await settle()
  expect(moveArgs).toHaveLength(1)
})

test('a list that changed after it was read stays open and moves nothing', async () => {
  await openServices(servicesCheck('one'))
  checkResult = servicesCheck('two')
  const first = render()?.confirm

  await first?.onConfirm()
  first?.onCancel()
  expect(moveArgs).toHaveLength(0)
  const second = render()?.confirm as unknown as { details: { props: Record<string, unknown> } }

  expect(second.details.props).toMatchObject({ changed: true, services: { revision: 'two' } })
  await render()?.confirm?.onConfirm()
  await settle()
  expect(moveArgs).toHaveLength(1)
})

test('another team or conversation never confirms with this list', async () => {
  await openServices(servicesCheck('one'))
  expect(render({ teamId: 'agencia' })?.confirm).toBeUndefined()
  expect(
    render({ activeTab: { ...base.activeTab, sessionId: 'outra-conversa' } })?.confirm,
  ).toBeUndefined()
  expect(render()?.confirm).toBeDefined()
})

test('what the conversation already leaves out asks nothing new', async () => {
  const left = servicesCheck('one')

  Object.assign(left.services.items[0] ?? {}, { reason: 'not_allowed' })
  await openServices(left)
  expect(moveArgs).toHaveLength(1)
})

test('going to another conversation while the list is checked again moves nothing', async () => {
  await openServices(servicesCheck('one'))
  const confirming = render()?.confirm?.onConfirm()

  render({ activeTab: { ...base.activeTab, sessionId: 'outra-conversa' } })
  await confirming
  await settle()
  expect(moveArgs).toHaveLength(0)
})
