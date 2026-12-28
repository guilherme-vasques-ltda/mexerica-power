import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentDevice, AgentDeviceList } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'
import type { ReactNode } from 'react'

const dom = new Window()

mock.module('posthog-js', () => ({ default: {} }))

for (const key of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event'] as const)
  Object.defineProperty(globalThis, key, { configurable: true, value: dom[key] })
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true })

const devices = mock<() => Promise<AgentDeviceList>>()
const copy = mock(() => Promise.resolve())

Object.defineProperty(dom.navigator, 'clipboard', { value: { writeText: copy } })
const pause = mock(() => Promise.resolve())
const resume = mock(() => Promise.resolve())
const remove = mock(() => Promise.resolve())
const deleteBox = mock(async () => ({ machineLeft: false }))
const update = mock(() => Promise.resolve())
const rename = mock(() => Promise.resolve())
const localRename = mock(() => Promise.resolve())
const vault = mock(async () => ({ fingerprint: 'fixture' }))
const clear = mock(() => Promise.resolve())
const desktop = mock(() => Promise.withResolvers().promise)
const changed = mock()
const select = mock()
const settleList = () => dom.document.dispatchEvent(new dom.Event('visibilitychange'))
const unsubscribe = mock()
const errorToast = mock()
const successToast = mock()
const closeTeam = mock(async () => {})
const blocked = new Error(
  '__ATLAS_API_ERROR__{"code":"vault_box_in_use","message":"private fixture"}',
)

mock.module('../../components/ui/toast', () => ({
  toast: { error: errorToast, apiError: mock(), success: successToast, info: mock() },
}))
mock.module('../../components/ui/alert-dialog', () => ({
  AppAlertDialog: ({
    open,
    onConfirm,
    confirmLabel,
  }: {
    open: boolean
    onConfirm: () => Promise<void>
    confirmLabel: string
  }) => (open ? <button onClick={onConfirm}>{confirmLabel}</button> : null),
}))

Object.assign(dom, {
  api: {
    atlasDeleteTeam: closeTeam,
    boxListDevices: devices,
    boxPause: pause,
    boxResume: resume,
    boxDelete: deleteBox,
    boxRename: rename,
    boxClearCaches: clear,
    deviceRemove: remove,
    deviceSetLabel: localRename,
    deviceAppUpdate: update,
    vaultAddComputer: vault,
    openSessionDesktop: desktop,
    atlasListTeamMembers: async () => [{ id: 'other', name: 'Design team' }],
    localRuntimeGetState: async () => ({ deviceId: 'studio', userId: 'viewer', agents: {} }),
    onLocalRuntimeState: () => unsubscribe,
  },
})

mock.module('../../components/ui/menu', () => ({
  Menu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  MenuTrigger: ({
    children,
    'aria-label': label,
  }: {
    children: ReactNode
    'aria-label': string
  }) => <button aria-label={label}>{children}</button>,
  MenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  MenuItem: ({
    children,
    onClick,
    disabled,
  }: {
    children: ReactNode
    onClick?: () => void
    disabled?: boolean
  }) => (
    <button role="menuitem" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  MenuSeparator: () => null,
}))
mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: ({
    open,
    confirmLabel,
    onConfirm,
    onClose,
  }: {
    open: boolean
    confirmLabel: string
    onConfirm: () => unknown
    onClose: () => void
  }) =>
    open ? (
      <button
        onClick={async () => {
          await onConfirm()
          onClose()
        }}
      >
        {confirmLabel}
      </button>
    ) : null,
}))
mock.module('../../views/settings/LocalAgentShareDialog', () => ({
  LocalAgentShareDialog: ({ onSaved }: { onSaved: () => void }) => (
    <button onClick={onSaved}>Save local access</button>
  ),
}))
mock.module('../../views/settings/BoxAccessDialog', () => ({
  BoxAccessDialog: () => <p>Box access dialog</p>,
}))
mock.module('../../views/settings/BoxAgentSetup', () => ({
  BoxAgentSetup: ({ provider, onDone }: { provider: string; onDone: (id: string) => void }) => (
    <button onClick={() => onDone('new-runtime')}>Set up {provider}</button>
  ),
}))
mock.module('../../views/settings/RuntimeLoginDialog', () => ({
  RuntimeLoginDialog: ({ instance }: { instance: RuntimeInstance }) => (
    <p>Sign-in dialog: {instance.id}</p>
  ),
}))
mock.module('../../views/settings/ComputerSettingsDialog', () => ({
  ComputerSettingsMenuItem: ({ device, onOpen }: { device: AgentDevice; onOpen: () => void }) =>
    device.autoInstall === undefined ? null : (
      <button role="menuitem" onClick={onOpen}>
        Settings…
      </button>
    ),
  ComputerSettingsDialog: ({ open }: { open: boolean }) => open && <p>Computer settings dialog</p>,
}))

const { BoxRow } = await import('../../views/settings/BoxRow')
const { DangerZone } = await import('../../views/settings/DangerZone')
const { BoxSection } = await import('../../views/settings/BoxSection')
const { WorkspaceTabContext } = await import('../../hooks/useWorkspaceTab')
const { createRoot } = await import('react-dom/client')

const gb = 1024 ** 3
const time = '2026-12-01T12:00:00Z'
const studio: AgentDevice = {
  deviceId: 'studio',
  ownerUserId: 'viewer',
  label: 'StudioWithALongNameThatMustNeverBeTruncated',
  platform: 'darwin',
  model: 'MacBook Pro',
  access: 'owner',
  online: true,
  autoInstall: true,
  metricsStatus: 'live',
  metrics: {
    sampledAt: time,
    cpuPercent: 52,
    memory: { used: 13.3 * gb, total: 16 * gb },
    disk: { used: 294.9 * gb, total: 460.4 * gb },
  },
}

const agents: RuntimeInstance[] = [
  {
    id: 'claude',
    label: 'Claude Code',
    kind: 'local',
    provider: 'claude-code',
    status: 'active',
    createdAt: time,
    local: {
      deviceId: 'studio',
      deviceLabel: studio.label,
      ownerUserId: 'viewer',
      signedIn: true,
    },
  },
  {
    id: 'codex-id',
    label: 'Codex',
    kind: 'local',
    provider: 'codex',
    status: 'active',
    createdAt: time,
    local: {
      deviceId: 'studio',
      deviceLabel: studio.label,
      ownerUserId: 'viewer',
      signedIn: false,
      everSignedIn: true,
    },
  },
]

async function withView(
  node: ReactNode,
  check: (container: Window['document']['body']) => Promise<void>,
) {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  })

  dom.document.body.append(container)
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <WorkspaceTabContext.Provider
            value={{ tabId: 'settings', refreshKey: 0, pollTick: 0, isActive: true }}
          >
            {node}
          </WorkspaceTabContext.Provider>
        </QueryClientProvider>,
      )
    })
    await check(container)
  } finally {
    await act(() => root.unmount())
    client.clear()
    container.remove()
  }
}

const control = (container: Window['document']['body'], label: string, menu = false) =>
  [...container.querySelectorAll(menu ? '[role=menuitem]' : 'button:not([role=menuitem])')].find(
    (button) => button.textContent?.trim() === label || button.getAttribute('aria-label') === label,
  )

async function click(container: Window['document']['body'], label: string, menu = false) {
  const item = control(container, label, menu)

  assert.ok(item, label)
  await act(async () => item.click())
}

async function enterName(view: Window['document']['body'], name: string) {
  const field = view.querySelector('input[aria-label="Computer name"]')

  assert.ok(field)
  const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  assert.ok(setValue)
  await act(async () => {
    setValue.call(field, name)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await act(async () =>
    field.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
  )
}

const row = (device: AgentDevice, here = false, instances: RuntimeInstance[] = []) => (
  <ul>
    <BoxRow
      device={device}
      thisComputer={here}
      boxAvailable
      teamId="team"
      agents={instances}
      onSelect={select}
      onChanged={changed}
    />
  </ul>
)

test('API connections show in the computer list beside its CLIs; old OpenCode rows stay out', async () => {
  const original = agents[0]
  const variant = (
    provider: RuntimeInstance['provider'],
    id: string,
    name: string,
    apiCard?: boolean,
  ): RuntimeInstance => ({
    ...original,
    id,
    provider,
    label: name,
    local: original.local && {
      ...original.local,
      agentLabel: name,
      ...(apiCard && { engine: { origin: 'embedded', version: '1.8.0', kind: 'card' } }),
    },
  })

  await withView(
    row(studio, true, [
      original,
      variant('opencode', 'standalone', 'OpenCode'),
      variant('opencode', 'legacy-a', 'Maritaca AI'),
      variant('opencode', 'legacy-b', 'OpenRouter'),
      variant('mexerica-engine', 'api-card', 'Maritaca AI - Connection 1', true),
      variant('pi', 'separate-cli', 'Pi'),
      variant('mexerica-engine', 'bundled', 'Mexerica Engine'),
    ]),
    async (view) => {
      const list = view.querySelector('ul[aria-label="AIs"]')

      assert.ok(list)
      const tiles = [...list.querySelectorAll(':scope > li > button')].map(
        (button) => button.textContent,
      )

      assert.doesNotMatch(tiles.join(' '), /OpenCode|OpenRouter/u)
      assert.ok(tiles.includes('Maritaca AI - Connection 1'))
      assert.ok(tiles.includes('Pi'))
      assert.ok(tiles.includes('Built-in AI'))
      await click(view, 'Maritaca AI - Connection 1')
      assert.equal(select.mock.calls.at(-1)?.[0], 'api-card')
      await click(view, 'Built-in AI')
      assert.equal(select.mock.calls.at(-1)?.[0], 'bundled')
    },
  )
})

test('loading, initial error and Retry, empty, and ten computers share the same section', async () => {
  const request = Promise.withResolvers<AgentDeviceList>()

  devices.mockReturnValueOnce(request.promise).mockResolvedValueOnce({ devices: [] })
  devices.mockResolvedValueOnce({
    devices: Array.from({ length: 10 }, (_, i) => ({
      ...studio,
      deviceId: String(i),
      label: `Computer ${i + 1}`,
    })),
  })
  await withView(
    <BoxSection teamId="team" instances={[]} onSelect={select} canCreate />,
    async (view) => {
      assert.match(view.textContent ?? '', /Loading…/)
      await act(async () => request.reject(new Error('fixture')))
      assert.match(view.textContent ?? '', /Could not load computers/)
      await click(view, 'Retry')
      assert.match(view.textContent ?? '', /No computers available/)
      await act(async () => settleList())
      assert.equal(view.querySelectorAll('ul[aria-label=Computers] > li').length, 10)
      assert.match(view.textContent ?? '', /Computer 10/)
    },
  )
})

test('runtime details show the last reported engine version on the right computer', async () => {
  const agent = agents[0]!
  const local = { ...agent.local!, engine: { origin: 'embedded' as const, version: '1.23.4' } }

  await withView(row(studio, true, [{ ...agent, local }]), async (view) => {
    assert.match(view.textContent ?? '', /Claude Code · 1\.23\.4/)
  })
})

test('running cards show the full name, model and gauges; runtime details, setup and sign-in still open', async () => {
  await withView(row(studio, true, agents), async (view) => {
    assert.match(view.textContent ?? '', /This computer.*Running.*macOS · MacBook Pro/s)
    assert.equal(view.querySelector('h3')?.textContent, studio.label)
    assert.equal(view.querySelector('img'), null)
    assert.deepEqual(
      [...view.querySelectorAll('[role=meter]')].map((meter) => [
        meter.getAttribute('aria-label'),
        meter.getAttribute('aria-valuetext'),
      ]),
      [
        ['CPU', '52%'],
        ['Memory', '83% · 13.3 of 16 GB'],
        ['Disk', '64% · 294.9 of 460.4 GB'],
      ],
    )
    await click(view, 'Claude Code')
    assert.deepEqual(select.mock.lastCall, ['claude'])
    await click(view, 'Codex · Sign in')
    assert.deepEqual(select.mock.lastCall, ['codex-id'])
    assert.ok(control(view, 'New AI'))
    await click(view, 'Claude Code', true)
    await click(view, 'Set up claude-code')
    assert.deepEqual(select.mock.lastCall, ['new-runtime'])
    await click(view, 'Sign in to Codex', true)
    assert.match(view.textContent ?? '', /Sign-in dialog: codex-id/)
    await click(view, 'Share')
    await click(view, 'Save local access')
    assert.ok(changed.mock.calls.length >= 2)
    await click(view, studio.label)
    await enterName(view, 'Renamed here')
    assert.deepEqual(localRename.mock.lastCall, ['Renamed here'])
  })
})

test('local management menu still opens sharing, settings, desktop, vault, update and removal', async () => {
  const device = {
    ...studio,
    desktopRuntimeId: 'remote-runtime',
    app: { version: '1.0.0', update: { version: '1.1.0', ready: true } },
  }

  await withView(row(device), async (view) => {
    await click(view, 'Manage access…', true)
    assert.ok(control(view, 'Save local access'))
    await click(view, 'Settings…', true)
    assert.match(view.textContent ?? '', /Computer settings dialog/)
    await click(view, 'Open desktop', true)
    assert.deepEqual(desktop.mock.lastCall, ['team', 'runtime/remote-runtime'])
    await click(view, 'Copy UID', true)
    assert.deepEqual(copy.mock.lastCall, ['studio'])
    await click(view, 'Add to Vault…', true)
    await click(view, 'Add to Vault')
    assert.deepEqual(vault.mock.lastCall, ['studio', 'team'])
    await click(view, 'Rename', true)
    await enterName(view, 'Remote label')
    assert.deepEqual(rename.mock.lastCall, ['studio', 'team', 'Remote label'])
    assert.ok(control(view, 'Update available'))
    await click(view, 'Update to v1.1.0', true)
    await click(view, 'Update and restart')
    assert.deepEqual(update.mock.lastCall, ['studio', 'team'])
    await click(view, 'Remove computer', true)
    await click(view, 'Remove computer')
    assert.deepEqual(remove.mock.lastCall, ['studio', 'team'])
  })
})

test('a blocked removal stays visible, does not identify a member, and retry asks again', async () => {
  const gone = mock()
  const verifyRetry = async () => {
    const [title, description, { action }] = errorToast.mock.lastCall!

    assert.equal(title, 'Nothing was deleted')
    assert.doesNotMatch(description, /private fixture/)
    assert.equal(action.label, 'Retry')
    await act(() => action.onClick())
  }
  const box: AgentDevice = {
    ...studio,
    deviceId: 'blocked',
    platform: 'linux',
    box: { provider: 'instabox', state: 'running' },
  }

  deleteBox.mockRejectedValueOnce(blocked)
  await withView(row(box), async (view) => {
    const before = deleteBox.mock.calls.length

    await click(view, 'Delete', true)
    await click(view, 'Delete computer')
    await verifyRetry()
    assert.equal(deleteBox.mock.calls.length, before + 1)
    await click(view, 'Delete computer')
    assert.equal(deleteBox.mock.calls.length, before + 2)
  })
  closeTeam.mockRejectedValueOnce(blocked)
  await withView(
    <DangerZone team={{ id: 'team', name: 'Team', isOwner: true } as never} onTeamRemoved={gone} />,
    async (view) => {
      const successes = successToast.mock.calls.length

      await click(view, 'Delete')
      await click(view, 'Delete team')
      assert.equal(gone.mock.calls.length, 0)
      assert.equal(successToast.mock.calls.length, successes)
      await verifyRetry()
      assert.equal(closeTeam.mock.calls.length, 1)
      await click(view, 'Delete team')
      assert.deepEqual(gone.mock.lastCall, ['team'])
    },
  )
})

test('Box actions keep their state and permission gates; shared computers have no management controls', async () => {
  assert.ok(studio.metrics)
  const box: AgentDevice = {
    ...studio,
    deviceId: 'box',
    platform: 'linux',
    box: { provider: 'instabox', state: 'running' },
    metrics: { ...studio.metrics, disk: { used: 95 * gb, total: 100 * gb } },
  }

  await withView(row(box), async (view) => {
    await click(view, 'Share')
    assert.match(view.textContent ?? '', /Box access dialog/)
    await click(view, 'Pause', true)
    assert.deepEqual(pause.mock.lastCall, ['box', 'team'])
    await click(view, 'Clear caches')
    const buttons = [...view.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Clear caches',
    )

    assert.equal(buttons.length, 2)
    await act(async () => buttons[1]?.click())
    assert.deepEqual(clear.mock.lastCall, ['box', 'team'])
    await click(view, 'Delete', true)
    await click(view, 'Delete computer')
    assert.deepEqual(deleteBox.mock.lastCall, ['box', 'team'])
  })
  await withView(
    row({
      ...box,
      deviceId: 'paused',
      online: false,
      metricsStatus: 'offline',
      box: { provider: 'instabox', state: 'paused' },
    }),
    async (view) => {
      assert.match(view.textContent ?? '', /Paused.*Computer offline/s)
      assert.equal(view.querySelector('[role=meter]'), null)
      await click(view, 'Resume')
      assert.deepEqual(resume.mock.lastCall, ['paused', 'team'])
      assert.match(view.textContent ?? '', /Resuming…/)
    },
  )
  await withView(
    row({ ...box, deviceId: 'failed', box: { provider: 'instabox', state: 'error' } }),
    async (view) => {
      assert.match(view.textContent ?? '', /Didn't start/)
      await click(view, 'Retry', true)
      assert.deepEqual(resume.mock.lastCall, ['failed', 'team'])
    },
  )
  await withView(
    row({
      ...studio,
      deviceId: 'offline',
      online: false,
      metricsStatus: 'stale',
      metricsReceivedAt: time,
    }),
    async (view) => {
      assert.match(view.textContent ?? '', /Offline.*Stale reading from/s)
      assert.ok(view.querySelector('[role=meter]'))
      assert.equal(control(view, 'New AI'), undefined)
    },
  )
  await withView(
    row({ ...studio, deviceId: 'shared', ownerUserId: 'other', access: 'use' }, false, agents),
    async (view) => {
      assert.match(view.textContent ?? '', /Shared by/)
      assert.match(view.textContent ?? '', /Ask (Design team|the owner)/)
      assert.equal(control(view, 'Share'), undefined)
      assert.equal(control(view, `Manage ${studio.label}`), undefined)
      assert.equal(view.querySelector('[role=menuitem]'), null)
      await click(view, 'Claude Code')
      assert.deepEqual(select.mock.lastCall, ['claude'])
    },
  )
})
