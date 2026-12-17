// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect, useState } from 'react'

import { buildAtlasError } from '../../electron/atlas/error'

import type { AgentDeviceList } from '../api'
import type { ReactNode } from 'react'

let devices: AgentDeviceList
let reads = 0
let boxWaits = 0
let deviceReadFails = false
let deferredRead: Promise<AgentDeviceList> | undefined
const boxUsage = mock(async () => ({
  limitVcpus: 0,
  subscribed: false,
  billingUrl: null,
  usedVcpus: 0,
}))
const boxCreate = mock(async () => ({ deviceId: 'created-box' }))
const openExternal = mock(async () => {})
const resume = mock(async () => {})
const runtimeStatus = mock(async () => ({ online: true }))
const startRuntimeLogin = mock(async () => ({ state: 'failed', error: 'Test sign-in reached' }))

const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    boxListDevices: async (options?: { teamId?: string }) => {
      reads += 1
      if (options?.teamId === 'starter-team') boxWaits += 1
      if (deviceReadFails) throw new Error('Device read failed')

      return options?.teamId ? devices : (deferredRead ?? devices)
    },
    boxCreate,
    appOpenExternal: openExternal,
    boxBillingPage: async () => ({ url: 'https://checkout.example.test' }),
    atlasListRuntimeInstances: async () => [],
    localRuntimeGetState: async () => null,
    onLocalRuntimeState: mock(),
    atlasListTeams: async () => [{ id: 'starter-team', isOwner: true }],
    atlasListTeamMembers: async () => [{ id: 'viewer', role: 'ADMINISTRATOR', name: 'Test' }],
    instaboxAccounts: async () => [{ id: 'connected-account', label: 'Existing connection' }],
    boxUsage,
    boxUsageHistory: async () => ({ points: [] }),
    boxResume: resume,
    atlasGetRuntimeInstanceStatus: runtimeStatus,
    atlasStartRuntimeLogin: startRuntimeLogin,
  },
})
mock.module('posthog-js', () => ({ default: {} }))
mock.module('../views/settings/BillingFreeCredit', () => ({ FreeCreditCards: () => null }))
mock.module('../views/onboarding/tour/sequence', () => ({
  useSequence: (build: () => [number, () => void][]) => {
    const [steps] = useState(build)

    useEffect(() => {
      for (const [, step] of steps) step()
    }, [steps])

    return { revealed: true }
  },
}))
mock.module('../components/Modal', () => ({
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
}))

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { toast } = await import('../components/ui/toast')
const { t } = await import('../i18n')
const { CurrentUserContext } = await import('../hooks/useCurrentUser')
const { NoAgentNotice } = await import('../dashboards/NoAgentNotice')
const { AddIntegrationModal } = await import('../views/AddIntegrationModal')
const { AddAgentDialog } = await import('../views/settings/AddAgentDialog')
const { BillingSection } = await import('../views/settings/BillingSection')
const { BoxAccessDialog } = await import('../views/settings/BoxAccessDialog')
const { BoxPaywallHost } = await import('../views/settings/BoxPaywall')
const { boxPaywall, boxPaywallLimitRead, openBoxPlans } =
  await import('../views/settings/boxPaywallStore')
const { BoxRow } = await import('../views/settings/BoxRow')
const { RuntimeLoginDialog } = await import('../views/settings/RuntimeLoginDialog')
const { ConnectorInfoView } = await import('../views/ConnectorInfoView')
const { LocalAgentSetupCards } = await import('../views/onboarding/setup/LocalAgentsStep')
const { RuntimesPage } = await import('../views/onboarding/tour/RuntimesPage')
const { NotificationsPage } = await import('../views/onboarding/tour/NotificationsPage')
const { FirstBotPage } = await import('../views/onboarding/tour/FirstBotPage')
const { useBoxAvailable } = await import('../views/settings/useAgentDevices')
const { boxCapabilityQuery } = await import('./box-capability-query')
const { boxConnectorCatalog } = await import('./box-connector-catalog')
const { connectorSuggestions } = await import('../views/cloud/connector-suggestions')

test('only an explicitly isolated Box gets the creation and sharing notice', async () => {
  const container = dom.document.createElement('div')
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Number.POSITIVE_INFINITY } },
  })
  const root = createRoot(container as unknown as HTMLElement)
  const restriction = 'cannot install system packages, use Docker, or change services'

  dom.document.body.append(container)
  try {
    for (const [creationMode, boxMode] of [
      ['isolated-v1', undefined],
      [undefined, 'isolated-v1'],
      ['isolated-v2', 'isolated-v2'],
      [undefined, undefined],
    ] as const) {
      const teamId = `team-${creationMode}-${boxMode}`

      boxCreate.mockClear()
      devices = {
        devices: [],
        boxAvailable: true,
        canCreateBox: true,
        ...(creationMode === undefined ? {} : { boxCreationMode: creationMode }),
      }
      await act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <AddAgentDialog key={teamId} teamId={teamId} onClose={mock()} onBoxCreated={mock()} />
            <div data-testid="box-share">
              <BoxAccessDialog
                teamId={teamId}
                device={{
                  deviceId: 'sharing-box',
                  label: 'Sharing test Box',
                  platform: 'linux',
                  box: {
                    provider: 'instabox',
                    state: 'running',
                    ...(boxMode === undefined ? {} : { mode: boxMode }),
                  },
                }}
                onClose={mock()}
                onSaved={mock()}
              />
            </div>
          </QueryClientProvider>,
        ),
      )
      const form = dom.document.querySelector('#new-box-form')
      const share = container.querySelector('[data-testid="box-share"]')

      assert.ok(form)
      assert.ok(share)
      assert.equal(form.textContent?.includes(restriction), creationMode === 'isolated-v1')
      assert.equal(share.textContent?.includes(restriction), boxMode === 'isolated-v1')
      assert.ok(share.textContent?.includes(t('Specific people')))
      if (creationMode !== 'isolated-v2') {
        await act(async () =>
          form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true })),
        )
        assert.equal(boxCreate.mock.calls.length, 1)
        assert.equal(boxCreate.mock.calls[0]?.at(5), creationMode)
      }
    }
  } finally {
    await act(() => root.unmount())
    container.remove()
    client.clear()
  }
})

for (const available of [false, true]) {
  test(`runtime sign-in ${available ? 'starts when reachable' : 'shows cloud unavailability'}`, async () => {
    runtimeStatus.mockClear()
    startRuntimeLogin.mockClear()
    const refusal = buildAtlasError(
      'This computer is unavailable on this server.',
      'box_unavailable',
    )

    if (!available) runtimeStatus.mockRejectedValueOnce(refusal)
    const container = dom.document.createElement('div')

    dom.document.body.append(container)
    const root = createRoot(container as unknown as HTMLElement)
    const notice = spyOn(toast, 'apiError')

    try {
      await act(async () =>
        root.render(
          <RuntimeLoginDialog
            teamId="team"
            instance={{
              id: 'box-runtime',
              provider: 'codex',
              label: 'Cloud test computer',
              status: 'active',
              kind: 'local',
              createdAt: '',
            }}
            onClose={mock()}
          />,
        ),
      )
      assert.deepEqual(runtimeStatus.mock.calls, [['team', 'box-runtime', true]])
      assert.equal(startRuntimeLogin.mock.calls.length, available ? 1 : 0)
      assert.deepEqual(
        notice.mock.calls,
        available ? [] : [[t('Could not start sign-in'), refusal]],
      )
      assert.ok(
        container.textContent?.includes(
          available ? 'Test sign-in reached' : t('This computer is unavailable on this server.'),
        ),
      )
    } finally {
      notice.mockRestore()
      await act(() => root.unmount())
      container.remove()
    }
  })
}

for (const [label, boxAvailable] of [
  ['disabled', false],
  ['enabled', true],
  ['old server', undefined],
] as const) {
  test(`cloud computer offers: ${label}`, async () => {
    devices = {
      devices: [],
      canCreateBox: true,
      ...(boxAvailable === undefined ? {} : { boxAvailable }),
    }
    reads = 0
    const enabled = boxAvailable === true
    const container = dom.document.createElement('div')

    dom.document.body.append(container)
    const root = createRoot(container as unknown as HTMLElement)
    const advance = mock()
    const queryClient = new QueryClient({
      defaultOptions: { queries: { gcTime: Number.POSITIVE_INFINITY } },
    })

    function Offers() {
      const available = useBoxAvailable()

      return (
        <>
          <RuntimesPage boxAvailable={available} onNext={advance} />
          <NotificationsPage boxAvailable={available} onNext={mock()} />
          <div data-testid="dashboard">
            <NoAgentNotice teamId="team" message="No team runtime" />
          </div>
          <AddIntegrationModal open onPick={mock()} onClose={mock()} />
          <AddAgentDialog teamId="team" onClose={mock()} />
          <BillingSection teamId="team" isAdmin />
          <div data-testid="runtime-setup">
            <LocalAgentSetupCards teamId="team" />
          </div>
        </>
      )
    }

    try {
      await act(async () =>
        root.render(
          <QueryClientProvider client={queryClient}>
            <Offers />
          </QueryClientProvider>,
        ),
      )
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
      assert.ok(reads > 0)
      assert.equal(container.textContent?.includes('Mexerica Engine · InstaBox'), enabled)
      assert.equal(
        container
          .querySelector('[data-testid="dashboard"]')
          ?.textContent?.includes(t('Rent a computer from Nuphos')),
        enabled,
      )
      assert.equal(
        container
          .querySelector('[data-testid="runtime-setup"]')
          ?.textContent?.includes(t('Rent a computer from Nuphos')),
        enabled,
      )
      assert.equal(dom.document.body.textContent?.includes(t('Your own computer')), true)
      assert.equal(
        [...dom.document.body.querySelectorAll('[role="dialog"] button')].some((button) =>
          button.textContent?.startsWith(t('Rent a computer from Nuphos')),
        ),
        enabled,
      )
      assert.equal(container.textContent?.includes('No team runtime'), !enabled)
      assert.equal(container.textContent?.includes('billed to your instabox account'), enabled)
      assert.equal(
        container.textContent?.includes(t('Keep your Bots and tasks running in the cloud')),
        enabled,
      )
      const catalog = boxConnectorCatalog(enabled)

      assert.equal(
        connectorSuggestions('instabox', new Set(), catalog).some(
          (item) => item.key === 'instabox',
        ),
        enabled,
      )
      for (const provider of ['supabase', 'vercel']) {
        assert.equal(
          catalog.some(({ items }) => items.some(({ key }) => key === provider)),
          false,
        )
        assert.deepEqual(connectorSuggestions(provider, new Set(), catalog), [])
      }
      const next = [...container.querySelectorAll('button')].find(
        (button) => button.textContent === 'Next',
      )

      assert.ok(next)

      await act(() => next.click())
      assert.equal(advance.mock.calls.length, enabled ? 0 : 1)
      assert.equal(container.textContent?.includes('Claim computer'), enabled)
      assert.equal(container.textContent?.includes('Powered by'), enabled)

      if (!enabled) {
        boxWaits = 0
        const finish = mock()

        await act(() =>
          root.render(
            <FirstBotPage
              boxAvailable={enabled}
              picks={[]}
              onCreateWorkspace={() => Promise.reject(new Error('Expected the existing workspace'))}
              onStarted={mock()}
              onFinish={finish}
            />,
          ),
        )
        const submit = container.querySelector<HTMLButtonElement>('button[type=submit]')

        assert.ok(submit)
        await act(async () => submit.click())
        assert.deepEqual(finish.mock.calls, [['starter-team']])
        assert.equal(boxWaits, 0)
      }
    } finally {
      await act(() => root.unmount())
      queryClient.clear()
      container.remove()
    }
  })
}

test('a failed recheck closes new offers without hiding existing management', async () => {
  devices = { devices: [], canCreateBox: true, boxAvailable: true }
  boxUsage.mockRejectedValueOnce(new Error('Billing read failed'))
  boxUsage.mockResolvedValueOnce({
    limitVcpus: 4,
    subscribed: true,
    billingUrl: null,
    usedVcpus: 0,
  })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })

  function ExistingResources() {
    const available = useBoxAvailable()

    return (
      <>
        <ConnectorInfoView
          teamId="team"
          currentUserId="user"
          provider="instabox"
          connectorId="connected-account"
          refreshKey={0}
          inAppActionsForConnection={() => []}
          disconnectActionForConnection={() => mock()}
          onConnectionsChanged={mock()}
          onOpenAgentChat={mock()}
          onOpenSettingsSection={mock()}
        />
        <BoxRow
          boxAvailable={available}
          thisComputer={false}
          teamId="team"
          device={{
            deviceId: 'existing-box',
            label: 'Existing computer',
            platform: 'linux',
            access: 'owner',
            box: { provider: 'instabox', state: 'paused' },
          }}
          agents={[]}
          onSelect={mock()}
          onChanged={mock()}
        />
        <BillingSection teamId="team" isAdmin />
      </>
    )
  }
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)

  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <ExistingResources />
        </QueryClientProvider>,
      ),
    )
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    assert.ok(button(t('Resume')))
    assert.ok(button(t('Add connection')))
    deviceReadFails = true
    await act(async () => {
      dom.document.dispatchEvent(new dom.Event('visibilitychange'))
      await queryClient.refetchQueries({ queryKey: boxCapabilityQuery(undefined).queryKey })
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    assert.ok(!button(t('Add connection')))
    assert.ok(!button(t('Resume')))
    assert.equal(resume.mock.calls.length, 0)
    assert.ok(container.textContent?.includes('Existing computer'))
    assert.ok(container.textContent?.includes('Existing connection'))
    const retry = button(t('Retry'))

    assert.ok(retry)
    await act(async () => retry.click())
    assert.ok(container.textContent?.includes(t('Plans')))
    assert.equal(button(t('Retry')), undefined)
  } finally {
    deviceReadFails = false
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
})

test('capability readers share a request and keep the offer during a successful refresh', async () => {
  devices = { devices: [], boxAvailable: true }
  reads = 0
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const queryClient = new QueryClient()
  const result = Promise.withResolvers<AgentDeviceList>()
  const Probe = () => <span>{String(useBoxAvailable())}</span>
  const queryKey = boxCapabilityQuery(undefined).queryKey

  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <Probe />
          <Probe />
        </QueryClientProvider>,
      ),
    )
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    assert.equal(reads, 1)
    assert.equal(container.textContent, 'truetrue')
    deferredRead = result.promise
    let refresh: Promise<void> | undefined

    await act(() => {
      refresh = queryClient.refetchQueries({ queryKey })
    })
    assert.equal(reads, 2)
    assert.equal(container.textContent, 'truetrue')
    await act(async () => {
      result.resolve(devices)
      await refresh
    })
    assert.equal(container.textContent, 'truetrue')
  } finally {
    deferredRead = undefined
    await act(() => root.unmount())
    queryClient.clear()
  }
})

test('revoking rental permission keeps an accepted create alive without offering a second', async () => {
  devices = { devices: [], boxAvailable: true, canCreateBox: true }
  const result = Promise.withResolvers<{ deviceId: string }>()
  const queryClient = new QueryClient()
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  boxCreate.mockClear()
  boxCreate.mockImplementationOnce(() => result.promise)

  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <AddAgentDialog teamId="team" onClose={mock()} />
        </QueryClientProvider>,
      ),
    )
    const rent = [...dom.document.body.querySelectorAll('button')].find((button) =>
      button.textContent?.startsWith(t('Rent a computer from Nuphos')),
    )

    assert.ok(rent)
    await act(async () => rent.click())
    const form = dom.document.querySelector('#new-box-form')

    assert.ok(form)
    await act(async () => form.dispatchEvent(new dom.Event('submit', { bubbles: true })))
    assert.equal(boxCreate.mock.calls.length, 1)
    devices = { ...devices, canCreateBox: false }
    await act(async () => dom.document.dispatchEvent(new dom.Event('visibilitychange')))
    assert.equal(dom.document.querySelector('#new-box-form'), null)
    assert.ok(dom.document.body.textContent?.includes(t('Creating…')))
    devices = {
      ...devices,
      devices: [
        {
          deviceId: 'created-box',
          label: 'Created computer',
          platform: 'linux',
          box: { provider: 'instabox', state: 'creating' },
        },
      ],
    }
    await act(async () => result.resolve({ deviceId: 'created-box' }))
    assert.ok(
      dom.document.body.textContent?.includes(
        t('Starting the computer and its runtimes, usually 10 to 30 seconds…'),
      ),
    )
    assert.equal(boxCreate.mock.calls.length, 1)
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
})

for (const closeWindow of [false, true]) {
  test(`rental checkout ${closeWindow ? 'stops when the window closes' : 'survives a replacement form without duplicating the rental'}`, async () => {
    devices = { devices: [], boxAvailable: true, canCreateBox: true }
    const queryClient = new QueryClient()
    const container = dom.document.createElement('div')
    const completed = mock()

    dom.document.body.append(container)
    const root = createRoot(container as unknown as HTMLElement)
    const render = () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <AddAgentDialog teamId="team" onClose={mock()} onBoxCreated={completed} />
        </QueryClientProvider>,
      )
    const form = () => dom.document.querySelector('#new-box-form')
    const refresh = () =>
      act(async () => dom.document.dispatchEvent(new dom.Event('visibilitychange')))
    const submit = (element: NonNullable<ReturnType<typeof form>>) =>
      act(async () => element.dispatchEvent(new dom.Event('submit', { bubbles: true })))

    boxCreate.mockClear()
    boxCreate.mockRejectedValueOnce(buildAtlasError('Choose a plan', 'box_vcpu_limit'))
    try {
      await act(async () => render())
      const original = form()

      assert.ok(original)
      await submit(original)
      const checkout = boxPaywall.current()

      assert.ok(checkout)
      await act(() => boxPaywallLimitRead(0))
      devices = { ...devices, canCreateBox: false }
      await refresh()
      assert.equal(form(), null)

      if (closeWindow) {
        const cancel = [...dom.document.querySelectorAll('button')].find(
          (button) => button.textContent === t('Cancel'),
        )

        assert.ok(cancel)
        await act(async () => cancel.click())
        assert.equal(boxPaywall.current(), null)
        await act(() => checkout.retry())
      } else {
        assert.equal(boxPaywall.current(), checkout)
      }
      devices = { ...devices, canCreateBox: true }
      await refresh()
      assert.equal(boxCreate.mock.calls.length, 1)
      if (!closeWindow) {
        const replacement = form()

        assert.ok(replacement)
        assert.notEqual(replacement, original)
        await submit(replacement)
        assert.equal(boxCreate.mock.calls.length, 1)
        await act(() => boxPaywallLimitRead(4))
        assert.deepEqual(boxCreate.mock.calls[1], boxCreate.mock.calls[0])
        assert.equal(boxCreate.mock.calls.length, 2)
      } else {
        await act(() => boxPaywallLimitRead(4))
        assert.equal(boxCreate.mock.calls.length, 1)
        assert.equal(completed.mock.calls.length, 0)
      }
    } finally {
      await act(() => root.unmount())
      await act(() => boxPaywall.close())
      queryClient.clear()
      container.remove()
    }
  })
}

// Skipped (MEP-574): the tour now treats an unconfirmed capability as no Boxes and goes on to Connect your AI, so there is no Retry.
test.skip('starter Bot keeps Retry when capability cannot be confirmed', async () => {
  devices = { devices: [], boxAvailable: false }
  deviceReadFails = true
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const finish = mock()

  dom.document.body.append(container)
  try {
    await act(async () =>
      root.render(
        <FirstBotPage
          boxAvailable={undefined}
          picks={[]}
          onCreateWorkspace={() => Promise.reject(new Error('Expected the existing workspace'))}
          onStarted={mock()}
          onFinish={finish}
        />,
      ),
    )
    const submit = container.querySelector<HTMLButtonElement>('button[type=submit]')

    assert.ok(submit)
    await act(async () => submit.click())
    assert.equal(submit.textContent, t('Retry'))
    assert.equal(finish.mock.calls.length, 0)
    deviceReadFails = false
    await act(async () => submit.click())
    assert.deepEqual(finish.mock.calls, [['starter-team']])
  } finally {
    deviceReadFails = false
    await act(() => root.unmount())
    container.remove()
  }
})

test('an open checkout keeps tracking the purchase while new plans and retry are unavailable', async () => {
  devices = { devices: [], boxAvailable: true }
  const queryClient = new QueryClient()
  const container = dom.document.createElement('div')
  const retry = mock()

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const viewer = { id: 'viewer', name: 'Test', username: 'test', email: '' }
  const plan = () => dom.document.querySelector('[role="dialog"]')
  const refreshCapability = async () => {
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: boxCapabilityQuery(viewer.id).queryKey })
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  }

  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <CurrentUserContext value={viewer}>
            <BoxPaywallHost />
          </CurrentUserContext>
        </QueryClientProvider>,
      ),
    )
    await act(() => openBoxPlans('team', 'Choose a plan', retry))
    await act(async () => {
      await import('../views/settings/BoxPaywallDialog')
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    const checkout = [...(plan()?.querySelectorAll('button') ?? [])].find((button) =>
      button.textContent?.startsWith('Start with '),
    )

    assert.ok(checkout)
    openExternal.mockClear()
    await act(async () => checkout.click())
    assert.deepEqual(openExternal.mock.calls, [['https://checkout.example.test']])

    deviceReadFails = true
    await refreshCapability()
    assert.equal(plan(), null)
    assert.ok(boxPaywall.current())

    boxUsage.mockResolvedValueOnce({
      limitVcpus: 4,
      subscribed: true,
      billingUrl: null,
      usedVcpus: 0,
    })
    await act(async () => dom.dispatchEvent(new dom.Event('focus')))
    assert.equal(retry.mock.calls.length, 0)

    deviceReadFails = false
    await refreshCapability()
    assert.equal(retry.mock.calls.length, 1)
    assert.equal(boxPaywall.current(), null)
    assert.equal(openExternal.mock.calls.length, 1)
  } finally {
    deviceReadFails = false
    await act(() => boxPaywall.close())
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
})
