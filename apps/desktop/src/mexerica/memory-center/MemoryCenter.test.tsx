// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { AgentMemoryItem } from '../../api'
import type { AtlasTeam } from '../../types'
import type { Instruction, InstructionScope } from '../../types/instructions'
import type { CenterCommand, Preferences } from './contract'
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
let revoked = false
let empty = false
let role: AtlasTeam['role'] = 'VIEWER'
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
        const { paused, ignoreSource } = cmd.change

        settings = {
          ...settings,
          paused: paused ?? settings.paused,
          revision: settings.revision + 1,
          ignoredSources: ignoreSource ? [ignoreSource.id] : [],
        }

        return settings
      }
      if (cmd.op === 'history')
        return {
          history: [{ text: 'Earlier text', revision: 1, at: '2026-01-01', origin: 'legacy' }],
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
      if (cmd.op === 'targets')
        return {
          targets: [
            { scope: 'channel', sessionId: 'room', title: 'Team channel', canWrite: true },
            { scope: 'bot', sessionId: 'bot', title: 'Private bot', canWrite: false },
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
    ) => {
      memoryReads.push(`${scope}:${state ?? 'live'}`)

      return {
        enabled,
        memories: enabled && !empty ? [memory] : [],
        hasMore: false,
        nextCursor: null,
      }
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

      return { ...memory, id, ...(id === 'm' ? {} : { text: 'A fact further down the list' }) }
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
    onPrimaryAction,
  }: {
    rows: AgentMemoryItem[]
    onPrimaryAction: (row: AgentMemoryItem) => void
  }) =>
    rows.map((row) => (
      <button key={row.id} onClick={() => onPrimaryAction(row)}>
        {row.text}
      </button>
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
const { resolveMemorySettings } = await import('./settings-route')
const { openMemory } = await import('./openMemory')
const client = new QueryClient()
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  user = 'owner'
  enabled = false
  revoked = false
  empty = false
  openFailure = undefined
  role = 'VIEWER'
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
  const options = await open('Private task')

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
  assert.deepEqual(commands, [])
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
  assert.deepEqual(commands, [])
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

test('sharing a channel entry requires consent to the displayed audience and entry revision', async () => {
  await render()
  await click('Notebooks')
  await click('Share with current members')
  const dialog = body.querySelector('[role=alertdialog]')

  assert.ok(dialog)
  assert.match(dialog.textContent, /Team channel/)
  assert.match(dialog.textContent, /including bots/)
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
