// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentDevice } from '../../api/device-types'
import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { RuntimeInstance } from '../../types/runtime'

const toastErrors: { title: unknown; description: unknown }[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (title: unknown, description: unknown) => {
      toastErrors.push({ title, description })
    },
    apiError: (title: unknown, description: unknown) => {
      toastErrors.push({ title, description })
    },
  },
}))

const cachesAsked: string[] = []

mock.module('../../views/settings/ComputerNotices', () => ({
  ClearCachesConfirm: ({ device, open }: { device: AgentDevice; open: boolean }) => {
    if (open) cachesAsked.push(device.label)

    return null
  },
}))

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

const { createRoot } = await import('react-dom/client')
const { clearPressureDismissals, usePressureHandoff } = await import('./PressureHandoffBanner')
const { PRESSURE_DISMISS_TTL_MS } = await import('./pressureHandoff')

const GB = 1024 ** 3

const makeDevice = (over: Partial<AgentDevice> = {}): AgentDevice => ({
  deviceId: 'mac-a',
  label: 'Mac A',
  platform: 'darwin',
  online: true,
  metricsStatus: 'live',
  metrics: {
    sampledAt: new Date().toISOString(),
    cpuPercent: 20,
    memory: { used: 8 * GB, total: 16 * GB },
    disk: { used: 40 * GB, total: 100 * GB },
  },
  ...over,
})

const pressuredDevice = (over: Partial<AgentDevice> = {}) =>
  makeDevice({
    metrics: {
      ...makeDevice().metrics!,
      memory: { used: 15 * GB, total: 16 * GB },
      sessions: [{ label: 'codex', bytes: 5 * GB }],
    },
    ...over,
  })

const healthyDevice = (id = 'mac-b', label = 'Mac B', usedGb = 5) =>
  makeDevice({
    deviceId: id,
    label,
    access: 'owner',
    metrics: {
      ...makeDevice().metrics!,
      memory: { used: usedGb * GB, total: 16 * GB },
    },
  })

const runtime = (id: string, deviceId: string, deviceLabel: string): RuntimeInstance => ({
  id,
  provider: 'claude-code',
  label: `Claude Code on ${deviceLabel}`,
  status: 'active',
  kind: 'local',
  createdAt: '2026-01-01T00:00:00Z',
  local: {
    ownerUserId: 'u1',
    deviceId,
    deviceLabel,
    online: true,
    signedIn: true,
  },
})

function Harness(props: Parameters<typeof usePressureHandoff>[0]) {
  const { banner } = usePressureHandoff(props)

  return banner
}

async function mount(props: Parameters<typeof usePressureHandoff>[0]) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => {
    root.render(createElement(Harness, props))
  })

  return {
    container,
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

const findButton = (container: Element, text: string) =>
  [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes(text))

test('renders nothing when healthy, stale, or offline', async () => {
  const current = makeDevice()
  const control = {
    sessionId: 's1',
    value: { id: 'rt-a', provider: 'claude-code', label: 'A' },
    options: [runtime('rt-a', 'mac-a', 'Mac A'), runtime('rt-b', 'mac-b', 'Mac B')],
    onSelect: () => {},
  } as RuntimeControl

  for (const device of [
    current,
    pressuredDevice({ metricsStatus: 'stale' }),
    pressuredDevice({ metricsStatus: 'offline' }),
  ]) {
    const view = await mount({
      active: true,
      sessionId: 's1',
      device,
      devices: [device, healthyDevice()],
      runtimeControl: control,
    })

    assert.equal(view.container.querySelector('[role=region]'), null)
    await view.unmount()
  }
})

test('shows info-only notice without move button when no healthy target exists', async () => {
  const current = pressuredDevice()
  const busy = healthyDevice('mac-b', 'Mac B', 12) // 75% RAM, no headroom
  const view = await mount({
    active: true,
    sessionId: 's1',
    device: current,
    devices: [current, busy],
    runtimeControl: {
      sessionId: 's1',
      value: { id: 'rt-a', provider: 'claude-code', label: 'A' },
      options: [runtime('rt-a', 'mac-a', 'Mac A'), runtime('rt-b', 'mac-b', 'Mac B')],
      onSelect: () => {},
    },
  })

  assert.match(view.container.textContent ?? '', /No other healthy machine/)
  // Where the open details of an Agent end, so they never cover it in a narrow window.
  assert.ok(view.container.querySelector('[role=region][data-composer-overlay]'))
  assert.equal(findButton(view.container, 'Move to'), undefined)
  await view.unmount()
})

test('offers one-click move to healthy target without auto-migrating on render', async () => {
  const calls: [string, string | undefined][] = []
  const current = pressuredDevice()
  const target = healthyDevice('mac-b', 'Mac B', 4)
  const view = await mount({
    active: true,
    sessionId: 's1',
    device: current,
    devices: [current, target],
    runtimeControl: {
      sessionId: 's1',
      value: { id: 'rt-a', provider: 'claude-code', label: 'A' },
      options: [runtime('rt-a', 'mac-a', 'Mac A'), runtime('rt-b', 'mac-b', 'Mac B')],
      onSelect: (id, access) => {
        calls.push([id, access])
      },
    },
  })

  assert.equal(calls.length, 0)
  assert.match(view.container.textContent ?? '', /Mac B has spare capacity/)
  const moveBtn = findButton(view.container, 'Move to Mac B')

  assert.ok(moveBtn)
  await act(async () => {
    moveBtn.click()
  })
  assert.deepEqual(calls, [['rt-b', 'owner']])
  await view.unmount()
})

test('a cloud computer you manage offers to free its full disk beside the move', async () => {
  const full = (over: Partial<AgentDevice>) =>
    makeDevice({
      label: 'Cloud A',
      metrics: { ...makeDevice().metrics!, disk: { used: 93 * GB, total: 100 * GB } },
      box: { provider: 'instabox', state: 'running' } as unknown as AgentDevice['box'],
      ...over,
    })
  const show = (device: AgentDevice) =>
    mount({
      active: true,
      sessionId: 's-free',
      device,
      devices: [device, healthyDevice()],
      runtimeControl: {
        sessionId: 's-free',
        teamId: 'team',
        value: { id: 'rt-a', provider: 'claude-code', label: 'A' },
        options: [runtime('rt-a', 'mac-a', 'Cloud A'), runtime('rt-b', 'mac-b', 'Mac B')],
        onSelect: () => {},
      } as RuntimeControl,
    })
  const managed = await show(full({ access: 'owner' }))

  assert.ok(findButton(managed.container, 'Move to Mac B'))
  const free = findButton(managed.container, 'Free space')

  assert.ok(free)
  await act(() => {
    free.click()
  })
  assert.equal(cachesAsked.at(-1), 'Cloud A')
  await managed.unmount()

  const shared = await show(full({ access: 'use' }))

  assert.ok(findButton(shared.container, 'Move to Mac B'))
  assert.equal(findButton(shared.container, 'Free space'), undefined)
  await shared.unmount()
})

test('requires explicit confirmation before moving when local files are unsynced', async () => {
  const calls: string[] = []
  const current = pressuredDevice()
  const target = healthyDevice('mac-b', 'Mac B', 4)
  const view = await mount({
    active: true,
    sessionId: 's1',
    device: current,
    devices: [current, target],
    hasUnsyncedLocalFiles: true,
    runtimeControl: {
      sessionId: 's1',
      value: { id: 'rt-a', provider: 'claude-code', label: 'A' },
      options: [runtime('rt-a', 'mac-a', 'Mac A'), runtime('rt-b', 'mac-b', 'Mac B')],
      onSelect: (id) => {
        calls.push(id)
      },
    },
  })

  const moveBtn = findButton(view.container, 'Move to Mac B')

  assert.ok(moveBtn)
  await act(() => {
    moveBtn.click()
  })
  assert.equal(calls.length, 0)
  assert.match(
    view.container.textContent ?? '',
    /Unsynced local files will not move with this conversation\. Continue moving to Mac B\?/,
  )

  const confirmBtn = findButton(view.container, 'Move anyway')

  assert.ok(confirmBtn)
  await act(async () => {
    confirmBtn.click()
  })
  assert.deepEqual(calls, ['rt-b'])
  await view.unmount()
})

test('surfaces toast error and resets moving state when move throws', async () => {
  toastErrors.length = 0
  const current = pressuredDevice()
  const target = healthyDevice('mac-b', 'Mac B', 4)
  const view = await mount({
    active: true,
    sessionId: 's1',
    device: current,
    devices: [current, target],
    runtimeControl: {
      sessionId: 's1',
      value: { id: 'rt-a', provider: 'claude-code', label: 'A' },
      options: [runtime('rt-a', 'mac-a', 'Mac A'), runtime('rt-b', 'mac-b', 'Mac B')],
      onSelect: async () => {
        throw new Error('move failed')
      },
    },
  })

  const moveBtn = findButton(view.container, 'Move to Mac B')

  assert.ok(moveBtn)
  await act(async () => {
    moveBtn.click()
  })
  assert.equal(toastErrors.length, 1)
  assert.equal(toastErrors[0]?.title, 'Could not move this conversation')
  assert.equal((findButton(view.container, 'Move to Mac B') as HTMLButtonElement).disabled, false)
  await view.unmount()
})

test('ignores double-click while transfer is in flight', async () => {
  let resolveMove!: () => void
  let callCount = 0
  const current = pressuredDevice()
  const target = healthyDevice('mac-b', 'Mac B', 4)
  const view = await mount({
    active: true,
    sessionId: 's1',
    device: current,
    devices: [current, target],
    runtimeControl: {
      sessionId: 's1',
      value: { id: 'rt-a', provider: 'claude-code', label: 'A' },
      options: [runtime('rt-a', 'mac-a', 'Mac A'), runtime('rt-b', 'mac-b', 'Mac B')],
      onSelect: () => {
        callCount += 1

        return new Promise<void>((resolve) => {
          resolveMove = resolve
        })
      },
    },
  })

  const moveBtn = findButton(view.container, 'Move to Mac B')!

  await act(() => {
    moveBtn.click()
    moveBtn.click()
  })
  assert.equal(callCount, 1)
  assert.equal((findButton(view.container, 'Moving…') as HTMLButtonElement).disabled, true)
  assert.equal(
    (view.container.querySelector('button[aria-label="Dismiss"]') as HTMLButtonElement).disabled,
    true,
  )
  await act(async () => {
    resolveMove()
  })
  await view.unmount()
})

test('stays disabled while runtimeControl.confirm dialog is open', async () => {
  clearPressureDismissals()
  const current = pressuredDevice()
  const target = healthyDevice('mac-b', 'Mac B', 4)
  const view = await mount({
    active: true,
    sessionId: 's-confirm',
    device: current,
    devices: [current, target],
    runtimeControl: {
      sessionId: 's-confirm',
      value: { id: 'rt-a', provider: 'claude-code', label: 'A' },
      options: [runtime('rt-a', 'mac-a', 'Mac A'), runtime('rt-b', 'mac-b', 'Mac B')],
      onSelect: () => {},
      confirm: {
        title: 'Move to Mac B?',
        description: 'Folder missing.',
        confirmLabel: 'Move',
        onConfirm: () => {},
        onCancel: () => {},
      },
    },
  })

  const moveBtn = findButton(view.container, 'Moving…') as HTMLButtonElement

  assert.ok(moveBtn)
  assert.equal(moveBtn.disabled, true)
  await view.unmount()
})

test('dismiss persists across brief pressure oscillation and expires after TTL', async () => {
  clearPressureDismissals()
  let clock = 1_000_000
  const current = pressuredDevice()
  const target = healthyDevice('mac-b', 'Mac B', 4)
  const baseProps = {
    active: true,
    sessionId: 's-ttl',
    device: current,
    devices: [current, target],
    now: () => clock,
    runtimeControl: {
      sessionId: 's-ttl',
      value: { id: 'rt-a', provider: 'claude-code', label: 'A' },
      options: [runtime('rt-a', 'mac-a', 'Mac A'), runtime('rt-b', 'mac-b', 'Mac B')],
      onSelect: () => {},
    },
  }
  const view = await mount(baseProps)

  const dismissBtn = view.container.querySelector(
    'button[aria-label="Dismiss"]',
  ) as HTMLButtonElement

  assert.ok(dismissBtn)
  await act(() => {
    dismissBtn.click()
  })
  assert.equal(view.container.querySelector('[role=region]'), null)
  await view.unmount()

  // Pressure returns within TTL: stays dismissed.
  clock += 5_000
  const second = await mount(baseProps)

  assert.equal(second.container.querySelector('[role=region]'), null)
  await second.unmount()

  // After TTL expires, banner is allowed to show again.
  clock += PRESSURE_DISMISS_TTL_MS
  const third = await mount(baseProps)

  assert.ok(third.container.querySelector('[role=region]'))
  await third.unmount()
  clearPressureDismissals()
})
