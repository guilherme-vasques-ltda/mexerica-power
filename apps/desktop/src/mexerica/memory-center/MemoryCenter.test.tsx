// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { AgentMemoryItem } from '../../api'
import type { Column } from '../../components/Table'
import type { AtlasTeam } from '../../types'
import type { Instruction, InstructionScope } from '../../types/instructions'
import type { CenterCommand, HistoryVersion, Preferences } from './contract'
import type { MemorySettingsTab } from './settings-route'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
notifyManager.setScheduler(queueMicrotask)

const commands: CenterCommand[] = []
let user = 'owner'
let enabled = false
let settings: Preferences
let history: HistoryVersion[]
let consultationsUnavailable: boolean
let revoked = false
let targetsFail = false
let writeFails = false
let botWrites = false
let empty = false
let role: AtlasTeam['role'] = 'VIEWER'
let policyAvailable = true
let policy = { teamInstructions: true, personalInstructions: true, memory: true }
let managesInstructions = false
let offersResponseStyle = false
let audience = 'a'.repeat(64)
const memoryReads: string[] = []
const memoryOpens: string[][] = []
let openFailure: Error | undefined
const instructionReads: string[] = []
const instructionWrites: unknown[] = []
let instructions: Instruction[]
const memory: AgentMemoryItem = {
  id: 'm',
  type: 'fact',
  categories: [],
  text: 'One fact',
  convId: 'task',
  createdAt: '2026-01-01',
  updatedAt: '2026-01-02',
  userId: 'owner',
  appId: null,
  groupIds: [],
  governance: {
    revision: 3,
    feedback: null,
    confidence: 'contested',
    origin: 'saved',
    validUntil: null,
    expired: false,
  },
}
let listed = [memory]
let conflicts: string[] = []
const task = {
  teamId: 't',
  isOwner: true,
  owner: { id: 'owner' },
  generalAccess: 'none',
  sessionId: 'task',
  title: 'Private work',
  lastActiveAt: '2026-01-02',
}

Object.assign(dom, {
  api: {
    agentListConversations: async () => ({
      conversations: [
        task,
        ...[
          { avatar: 'bot' },
          { kind: 'channel' },
          { participantIds: ['other'] },
          { generalAccess: 'view' },
          { teamId: 'other' },
          { owner: { id: 'other' } },
        ].map((extra) => ({ ...task, ...extra, title: 'Excluded' })),
      ],
    }),
    memoryCenter: async (teamId: string, cmd: CenterCommand) => {
      commands.push(cmd)
      if (cmd.op === 'settings') return settings
      if (cmd.op === 'configure') {
        const { paused, ignoreSource, captureEnabled, dreamingEnabled, memoryModel } = cmd.change

        settings = {
          ...settings,
          paused: paused ?? settings.paused,
          captureEnabled: captureEnabled ?? settings.captureEnabled,
          dreamingEnabled: dreamingEnabled ?? settings.dreamingEnabled,
          memoryModel:
            memoryModel === undefined
              ? settings.memoryModel
              : memoryModel === 'auto'
                ? undefined
                : memoryModel,
          revision: settings.revision + 1,
          ignoredSources: ignoreSource ? [ignoreSource.id] : [],
        }

        return settings
      }
      if (cmd.op === 'history')
        return { history, ...(consultationsUnavailable ? { consultationsUnavailable: true } : {}) }
      if (cmd.op === 'reviewConsultation') {
        history = history.map((row) =>
          row.revision === cmd.revision
            ? {
                ...row,
                consultations: row.consultations?.map((item) =>
                  item.sessionId === cmd.sessionId ? { ...item, reviewed: true } : item,
                ),
              }
            : row,
        )

        return { ok: true }
      }
      if (cmd.op === 'reviews')
        return {
          items: [
            {
              id: 'p',
              revision: 2,
              kind: 'recurring',
              evidence: ['Repeated evidence'],
              memoryId: 'm',
            },
          ],
        }
      if (cmd.op === 'decide') return { ok: true, outcome: 'candidate' }
      if (cmd.op === 'batch') {
        if (revoked) throw new Error('denied')

        return { ok: true, done: cmd.items.length - conflicts.length, conflicts }
      }
      if (cmd.op === 'targets' && targetsFail) throw new Error('fetch failed')
      if (cmd.op === 'add' && writeFails) throw new Error('fetch failed')
      if (cmd.op === 'targets')
        return {
          targets: [
            { scope: 'channel', sessionId: 'room', title: 'Team channel', canWrite: true },
            { scope: 'bot', sessionId: 'bot', title: 'Private bot', canWrite: botWrites },
          ],
        }
      if (cmd.op === 'entries') {
        if (revoked) throw new Error('denied')

        return {
          items: [
            {
              kind: 'decision',
              id: 'n',
              text: [teamId, user, cmd.sessionId].join('/'),
              updatedAt: '2026-01-01',
              authorId: 'owner',
              origin: 'human',
              version: 2,
              canManage: true,
              share: { audience, readers: 4 },
            },
          ],
        }
      }

      return { ok: true }
    },
    agentListMemories: async (
      _cursor: string | undefined,
      _limit: number,
      _team: string,
      scope: string,
      state?: string,
      freshness?: string,
    ) => {
      memoryReads.push(`${scope}:${freshness ?? state ?? 'live'}`)

      return {
        enabled,
        memories: enabled && !empty && freshness !== 'soon' ? structuredClone(listed) : [],
        hasMore: false,
        nextCursor: null,
      }
    },
    atlasContextPolicy: async (
      _teamId: string,
      change?: { field: keyof typeof policy; enabled: boolean },
    ) => {
      if (!policyAvailable) return null
      if (change) policy = { ...policy, [change.field]: change.enabled }

      return policy
    },
    atlasListInstructions: async (teamId: string) => {
      instructionReads.push(teamId)

      return {
        personal: instructions.filter(({ scope }) => scope === 'personal'),
        team: instructions.filter(({ scope }) => scope === 'team'),
        canManageTeam: managesInstructions,
        responseStyle: offersResponseStyle
          ? { text: 'Brief and factual.', maxChars: 1200, isDefault: false }
          : undefined,
        limits: {
          titleChars: 100,
          contentChars: 1000,
          snippetsPerScope: 5,
          totalContentCharsPerScope: 5000,
        },
      }
    },
    atlasUpdateInstruction: async (teamId: string, id: string, input: Partial<Instruction>) => {
      instructionWrites.push({ teamId, id, input })
      instructions = instructions.map((item) => (item.id === id ? { ...item, ...input } : item))
    },
    agentGetMemory: async (id: string, teamId: string, scope: string) => {
      memoryOpens.push([id, teamId, scope])
      if (openFailure) throw openFailure

      return {
        ...structuredClone(memory),
        id,
        ...(id === 'm' ? {} : { text: 'A fact further down the list' }),
      }
    },
    agentGetMemoryScorecard: async () => ({ scores: {} }),
  },
})
mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => role }))
mock.module('../../views/settings/useAdminName', () => ({ useAdminName: () => null }))
mock.module('../../hooks/useCurrentUser', () => ({
  useCurrentUser: () => (user ? { id: user } : null),
}))
mock.module('../../components/ContextMenu', () => ({ ContextMenu: () => null }))
mock.module('../../components/EmptyState', () => ({
  EmptyState: ({ description }: { description: string }) => <p>{description}</p>,
}))
mock.module('../../components/Table', () => ({
  Table: ({
    rows,
    columns,
    onPrimaryAction,
    selectable,
    selectedKeys,
    onSelectedKeysChange,
  }: {
    rows: AgentMemoryItem[]
    columns: Column<AgentMemoryItem>[]
    onPrimaryAction: (row: AgentMemoryItem) => void
    selectable: boolean
    selectedKeys: Set<string>
    onSelectedKeysChange: (keys: Set<string>) => void
  }) =>
    rows.map((row) => (
      <div key={row.id}>
        {selectable && (
          <button onClick={() => onSelectedKeysChange(new Set([...selectedKeys, row.id]))}>
            Pick {row.id}
          </button>
        )}
        <button onClick={() => onPrimaryAction(row)}>{row.text}</button>
        {columns.find((column) => column.key === 'validity')?.render(row)}
      </div>
    )),
}))
mock.module('../methods/MemoryMethods', () => ({ MemoryMethods: () => <span>Methods panel</span> }))
mock.module('../project-memory/SharedProjects', () => ({
  SharedProjects: () => <span>Projects panel</span>,
}))
mock.module('posthog-js', () => ({ default: {} }))

const { createRoot } = await import('react-dom/client')
const body = dom.document.body
const host = body.appendChild(dom.document.createElement('div'))
const { MemorySettings } = await import('./MemorySettings')
const { BotMemorySection } = await import('../bot-settings/BotMemorySection')
const { resolveMemorySettings } = await import('./settings-route')
const { openMemory } = await import('./openMemory')
const client = new QueryClient()
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  user = 'owner'
  enabled = false
  revoked = false
  targetsFail = false
  writeFails = false
  botWrites = false
  empty = false
  openFailure = undefined
  listed = [memory]
  history = [{ text: 'Earlier text', revision: 1, at: '2026-01-01', origin: 'legacy' }]
  consultationsUnavailable = false
  conflicts = []
  role = 'VIEWER'
  policyAvailable = true
  policy = { teamInstructions: true, personalInstructions: true, memory: true }
  managesInstructions = false
  offersResponseStyle = false
  instructions = (['personal', 'team'] as const).map((scope: InstructionScope) => ({
    id: `${scope}-instruction`,
    scope,
    title: scope === 'personal' ? 'A private rule' : 'A shared rule',
    content: 'Start with a summary.',
    enabled: true,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    createdBy: 'owner',
    updatedBy: 'owner',
  }))
  audience = 'a'.repeat(64)
  settings = {
    paused: false,
    reviewEnabled: true,
    revision: 0,
    ignoredSources: [],
    temporaryTasks: [],
  }
  root = createRoot(host as unknown as HTMLElement)
})
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  commands.length = 0
  memoryReads.length = 0
  memoryOpens.length = 0
  instructionReads.length = 0
  instructionWrites.length = 0
})

function Screen({ teamId, section }: { teamId: string; section: string }) {
  const [tab, setTab] = useState<MemorySettingsTab>(resolveMemorySettings(section) ?? 'personal')

  return <MemorySettings team={{ id: teamId, name: 'Sample', role }} tab={tab} onSelect={setTab} />
}

async function render(teamId = 't', section = 'workspace.memories') {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        {user && (
          <Screen key={JSON.stringify([teamId, user, section])} teamId={teamId} section={section} />
        )}
      </QueryClientProvider>,
    ),
  )
}

function button(label: string) {
  const match = [...body.querySelectorAll('button')].find(
    (item) => item.textContent === label || item.getAttribute('aria-label') === label,
  )

  assert.ok(match, `Missing ${label} in ${body.textContent}`)

  return match
}

const click = (label: string) => act(async () => button(label).click())

async function open(label: string) {
  const control = button(label)

  await act(async () => {
    control.dispatchEvent(new dom.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }))
  })

  return [...body.querySelectorAll('[role=option]')].map((item) => item.textContent)
}

async function choose(label: string, text: string) {
  await open(label)
  const option = [...body.querySelectorAll('[role=option]')].find((item) =>
    item.textContent.includes(text),
  )

  assert.ok(option instanceof dom.HTMLElement, 'Missing option ' + text)
  await act(async () => option.click())
}

const museRoute = {
  id: 'memoria',
  provider: 'openrouter',
  model: 'meta/muse-ember-1.1',
  recommended: true,
  efforts: ['default', 'low', 'medium', 'high'] as const,
}
const ownKey = {
  runtimeId: 'local_owner_device_mexerica-engine_one',
  label: 'Work key · Laptop',
  company: 'openai',
  online: true,
  models: ['gpt-6.3-astra', 'gpt-6-luna'],
  model: 'gpt-6-luna',
  insteadOf: 'gpt-6.3-astra',
  inUse: true,
}
const statusText = () =>
  [...body.querySelectorAll('[role=status]')].map((one) => one.textContent).join(' ')
const savedModels = () =>
  commands.flatMap((cmd) => (cmd.op === 'configure' ? [cmd.change.memoryModel] : []))

test('with no choice and no key of their own, the person gets the model Mexerica pays for', async () => {
  settings = { ...settings, memoryModels: [museRoute], memoryConnections: [] }
  await render()
  await click('Preferences')
  assert.match(button('Provider').textContent, /Automatic/)
  assert.match(statusText(), /Muse Ember 1.1, from Mexerica, at no cost to you/)
  assert.match(statusText(), /Google or Microsoft/)
})

test('with no choice, the key in use helps and the screen says which model and company', async () => {
  settings = { ...settings, memoryModels: [museRoute], memoryConnections: [ownKey] }
  await render()
  await click('Preferences')
  assert.match(button('Provider').textContent, /Automatic/)
  assert.match(statusText(), /In use: gpt-6-luna. The phrase goes to OpenAI, on your account/)
  assert.match(statusText(), /gpt-6-luna helps in place of gpt-6.3-astra/)
  assert.doesNotMatch(statusText(), /Muse/)
})

test('an offline key is said, and never replaced by another company in silence', async () => {
  settings = {
    ...settings,
    memoryModels: [museRoute],
    memoryConnections: [{ ...ownKey, online: false }],
  }
  await render()
  await click('Preferences')
  assert.match(statusText(), /This connection is offline/)
  assert.match(statusText(), /OpenAI · Work key · Laptop/)
  assert.doesNotMatch(statusText(), /In use|helps in place/)
  assert.doesNotMatch(statusText(), /Muse/)
})

test('each choice is saved: own key, its model, the Mexerica one, Local and back to automatic', async () => {
  settings = { ...settings, memoryModels: [museRoute], memoryConnections: [ownKey] }
  await render()
  await click('Preferences')
  await choose('Provider', 'OpenAI · Work key · Laptop')
  await choose('Model', 'gpt-6.3-astra')
  assert.match(statusText(), /In use: gpt-6.3-astra/)
  assert.doesNotMatch(statusText(), /in place of/)
  await choose('Provider', 'Muse, from Mexerica · no cost to you')
  await choose('Reasoning', 'Medium')
  await choose('Provider', 'Local')
  assert.match(statusText(), /The phrase stays on the server/)
  await choose('Provider', 'Automatic')
  assert.deepEqual(savedModels(), [
    { runtimeId: ownKey.runtimeId, model: 'gpt-6-luna' },
    { runtimeId: ownKey.runtimeId, model: 'gpt-6.3-astra' },
    { routeId: 'memoria', effort: 'low' },
    { routeId: 'memoria', effort: 'medium' },
    null,
    'auto',
  ])
})

test('capture and Dreaming need separate consent and server support', async () => {
  await render()
  await click('Preferences')
  assert.doesNotMatch(body.textContent, /Save automatically|Dreaming|Memory model/)

  settings = {
    ...settings,
    captureEnabled: false,
    dreamingEnabled: false,
    reviewEnabled: false,
    lastDreamingReview: {
      day: '2026-06-15',
      reviewedAt: '2026-06-16T03:30:00Z',
      reviewed: 9,
      suggestions: 2,
    },
  }
  await click('Personal')
  await click('Preferences')
  assert.match(body.textContent, /Memories checked: 9 · Suggestions: 2/)
  await click('Save automatically')
  assert.equal(button('Dreaming').getAttribute('aria-checked'), 'false')
  await click('Dreaming')
  assert.equal(button('Save automatically').getAttribute('aria-checked'), 'true')
  await click('Save automatically')
  assert.deepEqual(
    commands.filter((cmd) => cmd.op === 'configure'),
    [
      { op: 'configure', revision: 0, change: { captureEnabled: true } },
      {
        op: 'configure',
        revision: 1,
        change: {
          dreamingEnabled: true,
          dreamingTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      },
      { op: 'configure', revision: 2, change: { captureEnabled: false } },
    ],
  )
  await click('Reviews')
  assert.doesNotMatch(body.textContent, /New reviews are off/)
})

test('disabled provider leaves every tab accessible, with revisioned private task controls', async () => {
  await render()
  assert.match(body.textContent, /available here/)
  await click('Methods')
  assert.match(body.textContent, /Methods panel/)
  await click('Projects')
  assert.match(body.textContent, /Projects panel/)
  await click('Personal')
  await click('Preferences')
  await click('Pause personal memory')
  assert.equal(button('Pause personal memory').getAttribute('aria-checked'), 'true')
  assert.equal(button('Block source').disabled, true)
  const options = await open('Private job')

  assert.equal(options.length, 1)
  assert.match(options[0], /Private work/)
  const option = body.querySelector('[role=option]')

  assert.ok(option instanceof dom.HTMLElement)
  await act(async () => option.click())
  await click('Block source')
  await click('Make temporary')
  assert.deepEqual(
    commands.filter((cmd) => cmd.op === 'configure'),
    [
      { op: 'configure', revision: 0, change: { paused: true } },
      { op: 'configure', revision: 1, change: { ignoreSource: { id: 'task', enabled: true } } },
      { op: 'configure', revision: 2, change: { temporaryTask: { id: 'task', enabled: true } } },
    ],
  )
})

test('memory health names each search state and stays hidden on servers without it', async () => {
  const states = [
    ['ready', /Search by meaning.*even when you use different words.*Working normally/],
    ['loading', /Until it is ready, Agents only find.*Getting ready/],
    ['off', /Agents only find memories with matching words\..*Off on this server/],
    ['failed', /Until it is back, Agents only find.*Unavailable right now/],
  ] as const

  await render()
  await click('Preferences')
  assert.match(body.textContent, /Pause personal memory/)
  assert.doesNotMatch(body.textContent, /Memory health/)
  for (const [status, text] of states) {
    settings = { ...settings, semantic: { status } }
    await act(async () => client.invalidateQueries())
    assert.match(body.textContent, /Memory health/)
    assert.match(body.textContent, text)
  }
  settings = { ...settings, semantic: { status: 'new-state' as 'off' } }
  await act(async () => client.invalidateQueries())
  assert.doesNotMatch(body.textContent, /Memory health/)
})

test('preferences explain when memories ask for a check, with the periods of the server', async () => {
  settings = { ...settings, shelfLife: { fact: 91, artifact: 31, episode: 15 } }
  await render()
  await click('Preferences')
  assert.match(body.textContent, /When to checkFacts ask for a check after 91 days/)
  assert.match(body.textContent, /files after 31 and episodes after 15/)
  assert.doesNotMatch(body.textContent, /Search by meaning/)
})

test('only memories past their period ask for a check, and Useful renews them', async () => {
  const saved = memory.governance!
  const old = { ...saved, stale: true, staleAfterDays: 90 }

  enabled = true
  try {
    memory.governance = old
    await render()
    assert.match(body.textContent, /One factNeeds a check/)
    await click('One fact')
    assert.match(
      body.textContent,
      /Not confirmed for more than 90 days\. If it still holds, mark it “Useful”/,
    )
    for (const [index, quiet] of [
      { ...old, stale: false },
      { ...old, expired: true },
      { ...old, feedback: 'wrong' as const },
      saved,
    ].entries()) {
      memory.governance = { ...quiet, revision: 10 + index }
      await act(async () => client.invalidateQueries())
      assert.doesNotMatch(body.textContent, /Needs a check|Not confirmed/)
    }
    memory.governance = { ...old, revision: 20, feedback: 'useful' }
    await act(async () => client.invalidateQueries())
    await click('Useful')
    assert.deepEqual(commands.filter((cmd) => cmd.op === 'manage').at(-1)?.change, {
      action: 'feedback',
      feedback: 'useful',
    })
  } finally {
    memory.governance = saved
  }
})

test('the validity column shows the time left, its reading and older servers as before', async () => {
  const saved = memory.governance!
  const cell = () =>
    [...host.querySelectorAll('[role=img]')].map((item) => item.getAttribute('aria-label'))
  const filled = () => host.querySelectorAll('[role=img] > .bg-current').length
  const rows = [
    [{ freshnessRatio: 1 }, 4, ['About 90 days left before it asks for a check.']],
    [{ freshnessRatio: 0.7 }, 3, ['About 63 days left before it asks for a check.']],
    [{ freshnessRatio: 0.3 }, 2, ['About 27 days left before it asks for a check.']],
    [{ freshnessRatio: 0.001 }, 2, ['About 1 day left before it asks for a check.']],
    [{ freshnessRatio: 0 }, 0, ['About 1 day left before it asks for a check.']],
    [{ freshnessRatio: null, staleAfterDays: null }, 4, ['Never asks for a check.']],
    [
      { freshnessRatio: 0.3, feedback: 'useful' },
      2,
      ['About 27 days left before it asks for a check.', 'Useful'],
    ],
    [{ freshnessRatio: 0.6, validUntil: '2099-01-02T12:00:00.000Z' }, 3, ['Valid until 1/2/2099']],
    [{}, 0, []],
    [{ freshnessRatio: 0, stale: true }, 0, []],
    [{ freshnessRatio: 0, stale: true, expired: true }, 0, []],
    [{ freshnessRatio: 0, stale: true, feedback: 'wrong' }, 0, []],
  ] as const

  enabled = true
  try {
    await render()
    for (const [index, [extra, level, labels]] of rows.entries()) {
      memory.governance = { ...saved, staleAfterDays: 90, ...extra, revision: 30 + index }
      await act(async () => client.invalidateQueries())
      assert.deepEqual([filled(), cell()], [level, labels], JSON.stringify(extra))
      if ('expired' in extra) assert.match(host.textContent, /One factExpired/)
      if ('feedback' in extra && extra.feedback === 'wrong')
        assert.match(host.textContent, /One factIncorrect/)
    }
  } finally {
    memory.governance = saved
  }
})

test('personal evidence requires explicit approval and never publishes a Skill', async () => {
  await render()
  await click('Reviews')
  assert.match(body.textContent, /Repeated evidence/)
  assert.equal(
    commands.some((cmd) => cmd.op === 'decide'),
    false,
  )
  await click('Mark as method candidate')
  assert.deepEqual(
    commands.find((cmd) => cmd.op === 'decide'),
    { op: 'decide', id: 'p', revision: 2, action: 'accept' },
  )
  assert.match(body.textContent, /Candidate saved/)
})

test('channel editors exclude notes, read-only targets hide writes and revoked rows disappear', async () => {
  await render()
  await click('Notebooks')
  assert.match(body.textContent, /t\/owner\/room/)
  await click('Add entry')
  assert.equal(button('Save').disabled, true)
  const kinds = await open('Entry type')

  assert.equal(kinds.includes('Note'), false)
  assert.equal(kinds.length, 5)
  await act(async () => {
    button('Entry type').dispatchEvent(
      new dom.KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }),
    )
  })
  await click('Cancel')
  await open('Notebook')
  const bot = [...body.querySelectorAll('[role=option]')].find((item) =>
    item.textContent.includes('Private bot'),
  )

  assert.ok(bot instanceof dom.HTMLElement)
  await act(async () => bot.click())
  assert.match(body.textContent, /t\/owner\/bot/)
  assert.doesNotMatch(
    body.textContent,
    /Add entry|Edit|Forget|Share with current members|t\/owner\/room/,
  )
  revoked = true
  await act(async () => client.invalidateQueries())
  assert.doesNotMatch(body.textContent, /t\/owner\/bot/)
  assert.match(body.textContent, /Could not load/)
})

test('account or team switch closes editors and cannot reuse previous results', async () => {
  await render()
  await click('Notebooks')
  await click('Edit')
  assert.ok(body.querySelector('textarea'))
  user = 'other'
  await render()
  assert.equal(body.querySelector('textarea'), null)
  await click('Notebooks')
  assert.doesNotMatch(body.textContent, /owner\/room/)
  assert.match(body.textContent, /t\/other\/room/)
  await render('new')
  await click('Notebooks')
  assert.match(body.textContent, /new\/other\/room/)
  user = ''
  await render()
  assert.equal(host.textContent, '')
})

test('history and confidence appear, team viewers cannot write and erasure requires confirmation', async () => {
  enabled = true
  await render()
  await click('Team')
  await click('One fact')
  assert.doesNotMatch(body.textContent, /Forget permanently|Useful|Version history/)
  await click('Personal')
  await click('One fact')
  assert.match(body.textContent, /Contested/)
  await click('Version history')
  assert.match(body.textContent, /Earlier text/)
  await click('Useful')
  await click('Forget permanently')
  assert.equal(commands.filter((cmd) => cmd.op === 'manage').length, 1)
  await click('Erase permanently')
  assert.deepEqual(
    commands.filter((cmd) => cmd.op === 'manage').map((cmd) => cmd.change),
    [{ action: 'feedback', feedback: 'useful' }, { action: 'forget' }],
  )
})

test('the current correction shows consultations and opening requires fresh access', async () => {
  enabled = true
  history = [
    {
      ...history[0]!,
      consultations: [
        { sessionId: 'task', title: 'Private proposal', at: '2026-01-02', reviewed: false },
      ],
    },
  ]
  const opens: unknown[] = []
  const recordOpen = (event: Event) => opens.push((event as CustomEvent<unknown>).detail)

  window.addEventListener('nuphos:open-in-app', recordOpen)
  try {
    await render()
    await click('One fact')
    await click('Version history')
    assert.doesNotMatch(body.textContent, /Private proposal/)
    await click('Review earlier conversations')
    assert.match(body.textContent, /Consulted before the correction/)
    assert.match(body.textContent, /Private proposal/)
    await click('Mark as reviewed')
    assert.deepEqual(
      commands.find(({ op }) => op === 'reviewConsultation'),
      {
        op: 'reviewConsultation',
        id: 'm',
        revision: 1,
        sessionId: 'task',
      },
    )
    assert.match(body.textContent, /Reviewed/)
    await click('Open')
    assert.equal(opens.length, 1)
    assert.match(String(opens[0]), /\/teams\/t\/agent\/task$/)

    history = [{ ...history[0]!, consultations: undefined }]
    await click('Open')
    assert.equal(opens.length, 1)
    assert.doesNotMatch(body.textContent, /Private proposal|Review earlier conversations/)
    assert.match(body.textContent, /Earlier text/)
  } finally {
    window.removeEventListener('nuphos:open-in-app', recordOpen)
  }
})

test('a failed consultation lookup keeps history visible and offers a retry', async () => {
  enabled = true
  consultationsUnavailable = true
  await render()
  await click('One fact')
  await click('Version history')
  assert.match(body.textContent, /Earlier text/)
  assert.match(body.textContent, /Could not load this section/)
  assert.doesNotMatch(body.textContent, /Review earlier conversations/)
  consultationsUnavailable = false
  await click('Retry')
  assert.match(body.textContent, /Earlier text/)
  assert.doesNotMatch(body.textContent, /Could not load this section/)
})

test('switching scopes only mounts the active list and opens its default filter', async () => {
  enabled = true
  await render()
  assert.deepEqual(memoryReads, ['personal:live'])
  assert.deepEqual(instructionReads, [])
  await click('Removed')
  await click('Team')
  assert.deepEqual(memoryReads, ['personal:live', 'personal:removed', 'team:live'])
  await click('Team instructions')
  assert.deepEqual(instructionReads, ['t'])
  assert.match(host.textContent, /A shared rule/)
  assert.doesNotMatch(host.textContent, /A private rule|One fact/)
  assert.ok(button('View'))
  assert.equal(button('Disable A shared rule').disabled, true)
  assert.doesNotMatch(host.textContent, /Add|Edit|Delete/)
  await click('Personal')
  assert.equal(memoryReads.at(-1), 'personal:live')
  assert.doesNotMatch(host.textContent, /A shared rule/)
  assert.deepEqual(instructionWrites, [])
  assert.deepEqual(new Set(commands.map((cmd) => cmd.op)), new Set(['settings']))
})

test('team memory and team instruction controls use independent permissions', async () => {
  role = 'EDITOR'
  enabled = true
  offersResponseStyle = true
  await render('t', 'workspace.memories#team')
  await click('One fact')
  assert.ok(button('Useful'))
  assert.doesNotMatch(host.textContent, /Response style/)
  await click('Team instructions')
  assert.equal(button('Disable A shared rule').disabled, true)
  assert.ok(button('View'))
  assert.equal(body.querySelector('textarea')?.readOnly, true)
  await click('Personal')
  await click('Personal instructions')
  assert.doesNotMatch(host.textContent, /Response style|A shared rule/)
  assert.deepEqual(instructionWrites, [])
  assert.deepEqual(new Set(commands.map((cmd) => cmd.op)), new Set(['settings']))
})

test('old instruction targets mount only their scope and save through the existing editor', async () => {
  role = 'EDITOR'
  managesInstructions = true
  await render('t', 'workspace.instructions')
  assert.deepEqual(memoryReads, [])
  assert.match(host.textContent, /A shared rule/)
  assert.doesNotMatch(host.textContent, /A private rule/)
  assert.deepEqual(instructionWrites, [])
  await click('Edit')
  await fill('textarea', 'Start with a short checklist.')
  await click('Save')
  assert.deepEqual(instructionWrites, [
    {
      teamId: 't',
      id: 'team-instruction',
      input: { title: 'A shared rule', content: 'Start with a short checklist.' },
    },
  ])
  await render('t', 'preferences.instructions')
  assert.match(host.textContent, /A private rule/)
  assert.match(host.textContent, /CLAUDE.md/)
  assert.doesNotMatch(host.textContent, /A shared rule/)
  await click('Edit')
  await fill('textarea', 'Use concise wording.')
  await click('Save')
  assert.deepEqual(instructionWrites.at(-1), {
    teamId: 't',
    id: 'personal-instruction',
    input: { title: 'A private rule', content: 'Use concise wording.' },
  })
  assert.deepEqual(memoryReads, [])
})

test('removed flat memories only allow restore or confirmed permanent erasure', async () => {
  enabled = true
  await render()
  await click('Removed')
  await click('One fact')
  assert.match(body.textContent, /Restore/)
  assert.doesNotMatch(body.textContent, /Correct|Useful|Validity/)
  await click('Forget permanently')
  await click('Cancel')
  assert.equal(
    commands.some((cmd) => cmd.op === 'manage'),
    false,
  )
})

async function fill(selector: string, value: string) {
  const field = body.querySelector(selector)

  assert.ok(field instanceof dom.HTMLTextAreaElement || field instanceof dom.HTMLInputElement)
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set

  assert.ok(setter)
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('correction and validity send the reviewed revision and a UTC timestamp', async () => {
  enabled = true
  await render()
  await click('One fact')
  await click('Correct')
  assert.equal(button('Save correction').disabled, true)
  await fill('textarea', '  New fact  ')
  await click('Save correction')
  await click('Validity')
  await fill('input[type=datetime-local]', '2000-01-02T10:00')
  assert.equal(button('Save validity').disabled, true)
  const future = '2099-01-02T10:00'

  await fill('input[type=datetime-local]', future)
  await click('Save validity')
  const base = { op: 'manage', scope: 'personal', revision: 3, id: 'm' }

  assert.deepEqual(
    commands.filter((cmd) => cmd.op === 'manage'),
    [
      { ...base, change: { action: 'correct', text: 'New fact' } },
      { ...base, change: { action: 'validity', validUntil: new Date(future).toISOString() } },
    ],
  )
})

test('review filters and batch actions act only on the picked memories', async () => {
  enabled = true
  listed = [memory, { ...memory, id: 'm2', text: 'Another fact' }]
  settings = { ...settings, checks: { stale: 2, soon: 0 } }
  const batches = () => commands.filter((cmd) => cmd.op === 'batch')

  await render()
  assert.doesNotMatch(host.textContent, /Still holds/)
  await click('Need a check (2)')
  assert.equal(memoryReads.at(-1), 'personal:stale')
  await click('Pick m')
  assert.match(host.textContent, /1 memory selected/)
  await click('Due in 15 days (0)')
  assert.match(host.textContent, /^(?!.*selected)/)
  await click('Need a check (2)')
  await click('Pick m')
  await click('Pick m2')
  await click('Still holds')
  const items = [
    { id: 'm', revision: 3 },
    { id: 'm2', revision: 3 },
  ]

  assert.deepEqual(batches(), [{ op: 'batch', items, action: 'verify' }])
  assert.doesNotMatch(host.textContent, /selected/)

  await click('Pick m')
  await click('Set validity')
  await fill('input[type=datetime-local]', '2000-01-02T10:00')
  assert.equal(button('Save validity').disabled, true)
  await fill('input[type=datetime-local]', '2099-01-02T10:00')
  await click('Save validity')
  assert.deepEqual(batches().at(-1), {
    op: 'batch',
    items: items.slice(0, 1),
    action: 'validity',
    validUntil: new Date('2099-01-02T10:00').toISOString(),
  })

  await click('Pick m')
  await click('Remove')
  assert.equal(batches().length, 2)
  await click('Cancel')
  assert.equal(batches().length, 2)
  await click('Remove')
  const confirm = body.querySelector('[role=alertdialog] button:last-child')

  assert.ok(confirm instanceof dom.HTMLButtonElement)
  await act(async () => confirm.click())
  assert.deepEqual(batches().at(-1), { op: 'batch', items: items.slice(0, 1), action: 'remove' })
})

test('a memory edited after it was picked goes to the server with the revision the person saw', async () => {
  enabled = true
  settings = { ...settings, checks: { stale: 1, soon: 0 } }
  await render()
  await click('Pick m')
  await click('Remove')
  listed = [
    { ...memory, text: 'Edited elsewhere', governance: { ...memory.governance, revision: 4 } },
  ]
  await act(async () => client.invalidateQueries())
  assert.match(host.textContent, /Edited elsewhere/)
  const confirm = body.querySelector('[role=alertdialog] button:last-child')

  assert.ok(confirm instanceof dom.HTMLButtonElement)
  await act(async () => confirm.click())
  assert.deepEqual(
    commands.filter((cmd) => cmd.op === 'batch'),
    [{ op: 'batch', items: [{ id: 'm', revision: 3 }], action: 'remove' }],
  )
})

test('a refused batch keeps the selection, and older servers show no filters', async () => {
  enabled = true
  revoked = true
  settings = { ...settings, checks: { stale: 1, soon: 0 } }
  await render()
  await click('Pick m')
  await click('Still holds')
  assert.match(host.textContent, /1 memory selected/)
  await click('Removed')
  assert.doesNotMatch(host.textContent, /Need a check|Pick m/)
  await click('Team')
  assert.doesNotMatch(host.textContent, /Need a check|Pick m/)
  settings = { ...settings, checks: undefined }
  await click('Personal')
  assert.match(host.textContent, /One fact/)
  assert.doesNotMatch(host.textContent, /Need a check|Pick m/)
})

test('sharing a channel entry requires consent to the displayed audience and entry revision', async () => {
  await render()
  await click('Notebooks')
  await click('Share with current members')
  const dialog = body.querySelector('[role=alertdialog]')

  assert.ok(dialog)
  assert.match(dialog.textContent, /Team channel/)
  assert.match(dialog.textContent, /including Agents/)
  assert.match(dialog.textContent, /4 in total/)
  await click('Cancel')
  assert.ok(!commands.some((cmd) => cmd.op === 'share'))
  await click('Share with current members')
  audience = 'c'.repeat(64)
  await act(async () => client.invalidateQueries())
  assert.equal(body.querySelector('[role=alertdialog]'), null)
  assert.ok(!commands.some((cmd) => cmd.op === 'share'))
  await click('Share with current members')
  await click('Share entry')
  assert.deepEqual(
    commands.filter((cmd) => cmd.op === 'share'),
    [{ op: 'share', sessionId: 'room', id: 'n', version: 2, audience }],
  )
  await click('Forgotten')
  assert.doesNotMatch(body.textContent, /Share with current members/)
  await click('Expired')
  assert.doesNotMatch(body.textContent, /Share with current members/)
})

test('restoring and purging a notebook use the selected entry version', async () => {
  await render()
  await click('Notebooks')
  await click('Forgotten')
  await click('Restore')
  await click('Save and restore')
  const entry = { id: 'n', sessionId: 'room', version: 2 }

  assert.deepEqual(
    commands.find((cmd) => cmd.op === 'edit'),
    {
      ...entry,
      op: 'edit',
      input: { text: 't/owner/room', kind: 'decision', expiresAt: null },
    },
  )
  await click('Erase permanently')
  assert.equal(
    commands.some((cmd) => cmd.op === 'remove'),
    false,
  )
  const confirm = body.querySelector('[role=alertdialog] button:last-child')

  assert.ok(confirm instanceof dom.HTMLButtonElement)
  await act(async () => confirm.click())
  assert.deepEqual(
    commands.find((cmd) => cmd.op === 'remove'),
    { ...entry, op: 'remove', purge: true },
  )
})

test('empty native lists still expose the notebook and review tabs', async () => {
  enabled = true
  empty = true
  await render()
  assert.doesNotMatch(body.textContent, /One fact/)
  await click('Notebooks')
  assert.match(body.textContent, /t\/owner\/room/)
  await click('Reviews')
  assert.match(body.textContent, /Repeated evidence/)
})

test('a memory opened from a chat shows its existing detail, even off the loaded page', async () => {
  enabled = true
  openMemory({ id: 'far', scope: 'team' })
  await render('t', 'workspace.memories#team')
  assert.deepEqual(memoryOpens, [['far', 't', 'team']])
  assert.match(body.textContent, /Team shared memory/)
  assert.match(body.textContent, /A fact further down the list/)
  await click('One fact')
  assert.doesNotMatch(body.textContent, /A fact further down the list/)
  await click('Personal')
  await click('Team')
  assert.doesNotMatch(body.textContent, /Team shared memory/)
})

test('a request for one scope never opens in the other', async () => {
  enabled = true
  openMemory({ id: 'far', scope: 'personal' })
  await render('t', 'workspace.memories#team')
  assert.deepEqual(memoryOpens, [])
  assert.doesNotMatch(body.textContent, /A fact further down the list/)
})

test('a memory removed or not readable shows one plain sentence and no detail', async () => {
  enabled = true
  openFailure = new Error('__ATLAS_API_ERROR__{"message":"Memory not found","code":"not_found"}')
  openMemory({ id: 'foreign', scope: 'personal' })
  await render()
  assert.match(body.textContent, /This memory was removed or you no longer have access to it\./)
  assert.doesNotMatch(body.textContent, /not_found|ATLAS|Memory not found|Personal memory/)
  await click('Close')
  assert.doesNotMatch(body.textContent, /no longer have access/)
  assert.match(body.textContent, /One fact/)
})

test('a detail that loses access while open closes, and a passing failure can be retried', async () => {
  enabled = true
  openFailure = new Error('fetch failed')
  openMemory({ id: 'far', scope: 'personal' })
  await render()
  assert.match(body.textContent, /Could not open this memory\./)
  assert.doesNotMatch(body.textContent, /fetch failed/)
  openFailure = undefined
  await click('Retry')
  assert.match(body.textContent, /A fact further down the list/)
  openFailure = new Error('__ATLAS_API_ERROR__{"message":"Memory not found","code":"not_found"}')
  await act(async () => client.invalidateQueries())
  assert.doesNotMatch(body.textContent, /A fact further down the list/)
  assert.match(body.textContent, /no longer have access/)
})

const written = () => body.querySelector('textarea')?.value ?? null
const readAgain = () => act(async () => client.invalidateQueries())
const pause = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })

async function write(value: string, field = body.querySelector<HTMLElement>('textarea')) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
}

async function drafting(label = 'Add entry') {
  await render()
  await click('Notebooks')
  await click(label)
  await write('My own words')
}

test('a new entry outlives a failed read of the entries, which leave the screen', async () => {
  await drafting()
  revoked = true
  await readAgain()
  assert.match(body.textContent, /Could not load/)
  assert.doesNotMatch(body.textContent, /t\/owner\/room/)
  assert.equal(written(), 'My own words')
  revoked = false
  await readAgain()
  assert.match(body.textContent, /t\/owner\/room/)
  assert.equal(written(), 'My own words')
})

test('a new entry outlives a failed read of the notebooks, which leave the screen', async () => {
  await drafting()
  targetsFail = true
  await readAgain()
  assert.match(body.textContent, /Could not load/)
  assert.doesNotMatch(body.textContent, /t\/owner\/room|Team channel/)
  targetsFail = false
  await readAgain()
  assert.match(body.textContent, /Team channel/)
  assert.equal(written(), 'My own words')
})

test('an entry that was not saved stays in its form when the reads fail too', async () => {
  await drafting()
  writeFails = true
  revoked = true
  targetsFail = true
  await click('Save')
  await pause(20)
  writeFails = false
  revoked = false
  targetsFail = false
  await readAgain()
  assert.equal(written(), 'My own words')
  await click('Save')
  await pause(20)
  assert.equal(written(), null)
  assert.equal(commands.filter((cmd) => cmd.op === 'add').length, 2)
})

test('searching keeps the entry being written', async () => {
  await drafting()
  const search = [...body.querySelectorAll('input')].find((el) => el.type !== 'datetime-local')

  await write('one', search as unknown as HTMLElement)
  await pause(400)
  assert.ok(commands.some((cmd) => cmd.op === 'entries' && cmd.query === 'one'))
  assert.equal(written(), 'My own words')
})

test('an entry being edited is hidden by a failed read and comes back as it was left', async () => {
  await drafting('Edit')
  revoked = true
  await readAgain()
  assert.equal(written(), null)
  assert.doesNotMatch(body.textContent, /My own words|t\/owner\/room/)
  revoked = false
  await readAgain()
  assert.equal(written(), 'My own words')
})

test('a confirmation closed by a failed read does not open again by itself', async () => {
  await render()
  await click('Notebooks')
  await click('Forget')
  assert.ok(body.querySelector('[role=alertdialog]'))
  revoked = true
  await readAgain()
  revoked = false
  await readAgain()
  assert.match(body.textContent, /t\/owner\/room/)
  assert.equal(body.querySelector('[role=alertdialog]'), null)
})

test('an entry kept through a failed read stays with its account and team', async () => {
  for (const [nextUser, nextTeam] of [
    ['other', 't'],
    ['owner', 'new'],
  ] as const) {
    user = 'owner'
    await drafting()
    revoked = true
    await readAgain()
    revoked = false
    user = nextUser
    await render(nextTeam)
    await click('Notebooks')
    assert.match(body.textContent, new RegExp(`${nextTeam}/${nextUser}/room`))
    assert.equal(written(), null)
  }
})

test('the notebook in the settings of a Bot keeps the entry too, for that Bot and team only', async () => {
  const show = (teamId: string) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <BotMemorySection teamId={teamId} bot="bot" />
        </QueryClientProvider>,
      ),
    )

  botWrites = true
  await show('t')
  await click('Add entry')
  await write('My own words')
  targetsFail = true
  await readAgain()
  assert.match(body.textContent, /Could not load/)
  assert.doesNotMatch(body.textContent, /t\/owner\/bot/)
  targetsFail = false
  await readAgain()
  assert.match(body.textContent, /t\/owner\/bot/)
  assert.equal(written(), 'My own words')
  await show('new')
  assert.match(body.textContent, /new\/owner\/bot/)
  assert.equal(written(), null)
})

test('a team pause keeps the saved personal choice and both instruction lists are one click apart', async () => {
  role = 'ADMINISTRATOR'
  managesInstructions = true
  policy.teamInstructions = false
  await render('t', 'preferences.instructions')
  const toggle = (name: string) =>
    host.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${name}"]`)!

  assert.equal(toggle('Personal instructions').disabled, true)
  assert.equal(toggle('Personal instructions').getAttribute('aria-checked'), 'true')
  assert.match(host.textContent, /Paused/)
  await click('Team instructions')
  assert.doesNotMatch(host.textContent, /A private rule/)
  assert.match(host.textContent, /A shared rule/)
  await act(async () => toggle('Team instructions').click())
  await click('Personal instructions')
  assert.match(host.textContent, /Active/)
  assert.equal(toggle('Personal instructions').disabled, false)
  assert.deepEqual(instructionWrites, [])
})

test('an older server keeps rules editable without guessing their effective status', async () => {
  policyAvailable = false
  await render('t', 'preferences.instructions')
  assert.match(host.textContent, /A private rule/)
  assert.doesNotMatch(host.textContent, /Active|Paused/)
  assert.equal(button('Disable A private rule').disabled, false)
})
test('a paused personal choice does not hide active team instructions', async () => {
  policy.personalInstructions = false
  await render('t', 'preferences.instructions')
  assert.match(host.textContent, /Paused/)
  await click('Team instructions')
  assert.match(host.textContent, /Active/)
  assert.equal(
    host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Team instructions"]')
      ?.disabled,
    true,
  )
  await click('Personal instructions')
  assert.match(host.textContent, /Paused/)
  assert.deepEqual(instructionWrites, [])
})
