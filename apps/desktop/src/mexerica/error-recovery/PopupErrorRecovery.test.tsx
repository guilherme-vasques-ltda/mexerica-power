// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterAll, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window({ url: 'https://app.mexerica.test/' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}
const originals = new Map<string, PropertyDescriptor | undefined>()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(browser)) {
  originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

let boxPaywallShouldFail = false
let agentSetupShouldFail = false
let avatarShouldFail = false
let mfaShouldFail = false

mock.module('../../lib/analytics', () => ({
  captureRendererException: () => 'evt-1',
}))
mock.module('../../lib/frontendErrorReporter', () => ({
  reportFrontendError: () => null,
  setFrontendErrorReporter: () => null,
}))
mock.module('../../api', () => ({
  api: {
    atlasReauthMfa: () => Promise.resolve(),
    atlasReauthWithPasskey: () => Promise.resolve(),
  },
}))
mock.module('../../views/settings/useAgentDevices', () => ({
  useBoxAvailable: () => true,
}))
mock.module('../../views/settings/BoxPaywallDialog', () => ({
  BoxPaywall: ({ request }: { request: { id: number } }) => {
    if (boxPaywallShouldFail) throw new Error('box paywall crash')

    return createElement(
      'div',
      { 'data-testid': 'box-paywall-ok' },
      `Paywall ${String(request.id)}`,
    )
  },
}))
mock.module('../../views/onboarding/setup/AgentSetupContent', () => ({
  AgentSetupContent: ({ request }: { request: { teamId?: string } }) => {
    if (agentSetupShouldFail) throw new Error('agent setup crash')

    return createElement(
      'div',
      { 'data-testid': 'agent-setup-ok' },
      `Setup ${request.teamId ?? ''}`,
    )
  },
}))
mock.module('../../components/agent/ChangeBotAvatarDialog', () => ({
  ChangeBotAvatarDialog: ({ request }: { request: { botId: string } }) => {
    if (avatarShouldFail) throw new Error('avatar crash')

    return createElement('div', { 'data-testid': 'avatar-ok' }, `Avatar ${request.botId}`)
  },
}))
mock.module('../../components/MfaCodeDialog', () => ({
  MfaCodeDialog: ({
    open,
    onSubmit,
  }: {
    open: boolean
    onSubmit: (code: string) => Promise<void>
  }) => {
    if (!open) return null
    if (mfaShouldFail) throw new Error('mfa crash')

    return createElement(
      'button',
      {
        type: 'button',
        'data-testid': 'mfa-submit',
        onClick: () => void onSubmit('123456'),
      },
      'Verify',
    )
  },
}))

const { createRoot } = await import('react-dom/client')
const { BoxPaywallHost } = await import('../../views/settings/BoxPaywall')
const { boxPaywall, openBoxPlans } = await import('../../views/settings/boxPaywallStore')
const { AgentSetupHost } = await import('../../views/onboarding/setup/AgentSetupHost')
const { agentSetup, openAgentSetup } = await import('../../views/onboarding/setup/agentSetupStore')
const { ChangeBotAvatarHost } = await import('../../components/agent/ChangeBotAvatarHost')
const { closeChangeBotAvatar, openChangeBotAvatar } = await import('../../lib/changeBotAvatar')
const { StepUpPrompt } = await import('../../components/StepUpPrompt')
const { withStepUp } = await import('../../lib/stepUp')

const REAUTH_REQUIRED = new Error(
  `__ATLAS_API_ERROR__${JSON.stringify({
    code: 'reauth_required',
    message: 'Confirm it’s you',
    details: { method: 'mfa' },
  })}`,
)

const originalConsoleError = console.error

async function suppressErrorLogs<T>(fn: () => Promise<T> | T): Promise<T> {
  console.error = () => {
    /* suppressed during intentional error boundary tests */
  }
  try {
    return await fn()
  } finally {
    console.error = originalConsoleError
  }
}

async function mount(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await suppressErrorLogs(() => act(() => root.render(element)))

  return {
    container,
    settle: () =>
      suppressErrorLogs(() =>
        act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 25))
        }),
      ),
    unmount: () => act(() => root.unmount()),
  }
}

beforeEach(() => {
  boxPaywallShouldFail = false
  agentSetupShouldFail = false
  avatarShouldFail = false
  mfaShouldFail = false
  dom.document.body.innerHTML = ''
})

afterAll(() => {
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})

test('dismissing BoxPaywallHost, AgentSetupHost, and ChangeBotAvatarHost errors lets new requests open', async () => {
  boxPaywallShouldFail = true
  let dismissedCount = 0
  const paywallView = await mount(createElement(BoxPaywallHost))

  try {
    await suppressErrorLogs(() =>
      act(() =>
        openBoxPlans(
          't1',
          'limit',
          () => {
            /* noop */
          },
          {
            onDismiss: () => {
              dismissedCount += 1
            },
          },
        ),
      ),
    )
    await paywallView.settle()
    const closeBtn = [...paywallView.container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Close'),
    )

    assert.ok(closeBtn)
    await act(() => closeBtn.click())
    assert.equal(dismissedCount, 1)
    assert.equal(boxPaywall.current(), null)

    boxPaywallShouldFail = false
    await act(() =>
      openBoxPlans('t1', 'limit', () => {
        /* noop */
      }),
    )
    await paywallView.settle()
    assert.ok(paywallView.container.querySelector('[data-testid="box-paywall-ok"]'))
  } finally {
    await act(() => boxPaywall.close())
    await paywallView.unmount()
  }

  agentSetupShouldFail = true
  const setupView = await mount(createElement(AgentSetupHost))

  try {
    await suppressErrorLogs(() => act(() => openAgentSetup('team-1')))
    await setupView.settle()
    const closeBtn = [...setupView.container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Close'),
    )

    assert.ok(closeBtn)
    await act(() => closeBtn.click())
    assert.equal(agentSetup.current(), null)

    agentSetupShouldFail = false
    await act(() => openAgentSetup('team-1'))
    await setupView.settle()
    assert.ok(setupView.container.querySelector('[data-testid="agent-setup-ok"]'))
  } finally {
    await act(() => agentSetup.close())
    await setupView.unmount()
  }

  avatarShouldFail = true
  const avatarView = await mount(createElement(ChangeBotAvatarHost))

  try {
    await suppressErrorLogs(() => act(() => openChangeBotAvatar({ teamId: 't1', botId: 'b1' })))
    await avatarView.settle()
    const closeBtn = [...avatarView.container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Close'),
    )

    assert.ok(closeBtn)
    await act(() => closeBtn.click())

    avatarShouldFail = false
    await act(() => openChangeBotAvatar({ teamId: 't1', botId: 'b1' }))
    await avatarView.settle()
    assert.ok(avatarView.container.querySelector('[data-testid="avatar-ok"]'))
  } finally {
    await act(() => closeChangeBotAvatar())
    await avatarView.unmount()
  }
})

test('dismissing or unmounting StepUpPrompt settles pending promises and lets subsequent 2FA calls succeed', async () => {
  mfaShouldFail = true
  let calls = 0
  const client = withStepUp({
    sensitiveAction: () => {
      calls += 1

      return calls === 2 ? Promise.resolve('ok') : Promise.reject(REAUTH_REQUIRED)
    },
  })

  const view = await mount(createElement(StepUpPrompt))

  try {
    let firstResult: unknown
    const firstPromise = client.sensitiveAction().catch((err: unknown) => {
      firstResult = err
    })

    await view.settle()
    const closeBtn = [...view.container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Close'),
    )

    assert.ok(closeBtn)
    await act(() => closeBtn.click())
    await firstPromise
    assert.equal(firstResult, REAUTH_REQUIRED)

    // Subsequent 2FA call opens StepUpPrompt again and completes once healthy.
    mfaShouldFail = false
    calls = 0
    const secondPromise = client.sensitiveAction()

    await view.settle()
    const submitBtn = view.container.querySelector(
      '[data-testid="mfa-submit"]',
    ) as HTMLButtonElement

    assert.ok(submitBtn)
    await act(() => submitBtn.click())
    assert.equal(await secondPromise, 'ok')
  } finally {
    await view.unmount()
  }

  // Unmounting while a step-up promise is pending resolves it instead of hanging forever.
  const unmountView = await mount(createElement(StepUpPrompt))

  calls = 0
  let unmountedResult: unknown
  const pendingPromise = client.sensitiveAction().catch((err: unknown) => {
    unmountedResult = err
  })

  await unmountView.settle()
  await unmountView.unmount()
  await pendingPromise
  assert.equal(unmountedResult, REAUTH_REQUIRED)
})
