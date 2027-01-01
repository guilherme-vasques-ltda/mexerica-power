import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { textInLocale } from '../../i18n'

import type { ReactNode } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  Event: dom.Event,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../api', () => ({ api: {} }))

const { createRoot } = await import('react-dom/client')
const { AddPersonConfirmation, ChoosePlan, Credits, YourPlan } = await import('./index')

async function mount(node: ReactNode) {
  const container = document.createElement('div')
  const root = createRoot(container)

  await act(async () => root.render(node))

  return {
    container,
    render: async (next: ReactNode) => act(async () => root.render(next)),
    unmount: async () => act(async () => root.unmount()),
  }
}

const findButton = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === label)

const quote = (amount: number, currency = 'USD') => ({ amount, currency })
const noOp = () => {}

test('quote loading disables confirmation and a new quote replaces the old one', async () => {
  const onIntervalChange = mock(noOp)
  const props = {
    audience: 'personal' as const,
    plan: 'cloud' as const,
    interval: 'month' as const,
    paidSeats: 1,
    isAdmin: true,
    onAudienceChange: noOp,
    onPlanChange: noOp,
    onIntervalChange,
    onPaidSeatsChange: noOp,
    onConfirm: noOp,
  }
  const view = await mount(<ChoosePlan {...props} quote={null} />)

  try {
    assert.equal(findButton(view.container, 'Continue')?.disabled, true)
    assert.ok(view.container.textContent?.includes('Loading…'))
    await view.render(<ChoosePlan {...props} quote={quote(18.75)} />)
    assert.equal(findButton(view.container, 'Continue')?.disabled, false)
    assert.ok(view.container.textContent?.includes('$18.75'))
    assert.ok(view.container.textContent?.includes('per month'))
    assert.ok(view.container.textContent?.includes('Cloud with AI'))
    assert.ok(view.container.textContent?.includes('Cloud'))

    const yearly = [...view.container.querySelectorAll('[role="radio"]')].find(
      (radio) => radio.textContent?.trim() === 'Yearly',
    )

    assert.ok(yearly)
    await act(async () => (yearly as HTMLElement).click())
    assert.deepEqual(onIntervalChange.mock.calls[0]?.[0], 'year')
    await view.render(<ChoosePlan {...props} interval="year" quote={quote(21.25)} />)
    assert.ok(view.container.textContent?.includes('$21.25'))
    assert.ok(view.container.textContent?.includes('per year'))
  } finally {
    await view.unmount()
  }
})

test('members see billing restrictions while administrators get purchase actions', async () => {
  const plan = {
    audience: 'business' as const,
    plan: 'cloud_ai' as const,
    interval: 'month' as const,
    paidSeats: 3,
    monthlyCreditsPerSeat: 500,
    periodStart: '2030-01-01',
    periodEnd: '2030-02-01',
    status: 'active' as const,
    paymentState: 'active' as const,
    seatsUsed: 2,
    credits: { monthly: 80, purchased: 10 },
  }
  const member = await mount(
    <YourPlan plan={plan} isAdmin={false} onChangePlan={noOp} onAddPerson={noOp} />,
  )

  try {
    assert.equal(findButton(member.container, 'Change plan'), undefined)
    assert.equal(findButton(member.container, 'Add a person'), undefined)
    assert.ok(member.container.textContent?.includes('Only administrators can change the plan'))
  } finally {
    await member.unmount()
  }

  const admin = await mount(<YourPlan plan={plan} isAdmin onChangePlan={noOp} onAddPerson={noOp} />)

  try {
    assert.ok(findButton(admin.container, 'Change plan'))
    assert.ok(findButton(admin.container, 'Add a person'))
  } finally {
    await admin.unmount()
  }

  const choosePlan = await mount(
    <ChoosePlan
      audience="personal"
      plan="cloud"
      interval="month"
      paidSeats={1}
      quote={quote(18.75)}
      isAdmin={false}
      onAudienceChange={noOp}
      onPlanChange={noOp}
      onIntervalChange={noOp}
      onPaidSeatsChange={noOp}
      onConfirm={noOp}
    />,
  )

  try {
    assert.equal(findButton(choosePlan.container, 'Continue'), undefined)
    assert.ok(
      choosePlan.container.textContent?.includes(
        'Only administrators can change the plan or add a person.',
      ),
    )
  } finally {
    await choosePlan.unmount()
  }
})

test('empty credits keep conversations available and reject top-up without a monthly limit', async () => {
  const onToggle = mock(noOp)
  const view = await mount(
    <Credits
      balances={{ monthly: 0, purchased: 0 }}
      level="empty"
      packs={[
        { id: 'small', credits: 100, quote: quote(3.25) },
        { id: 'medium', credits: 500, quote: quote(13.5) },
        { id: 'large', credits: 1200, quote: quote(28.75) },
      ]}
      isAdmin
      autoTopUpEnabled={false}
      monthlyLimit={null}
      limitOptions={[]}
      onBuyPack={noOp}
      onUseOwnAI={noOp}
      onToggleAutoTopUp={onToggle}
      onMonthlyLimitChange={noOp}
    />,
  )

  try {
    assert.ok(
      view.container.textContent?.includes(
        'Buy more credits, use your own AI, or wait for renewal.',
      ),
    )
    assert.ok(view.container.textContent?.includes('Your conversations and files stay available.'))
    assert.ok(findButton(view.container, 'Use your own AI'))
    const topUp = view.container.querySelector<HTMLButtonElement>('[role="switch"]')

    assert.ok(topUp)
    assert.equal(topUp.disabled, true)
    assert.equal(topUp.getAttribute('aria-checked'), 'false')
    await act(async () => topUp.click())
    assert.equal(onToggle.mock.calls.length, 0)
    assert.equal(
      [...view.container.querySelectorAll('button')].filter(
        (button) => button.textContent?.trim() === 'Buy credits',
      ).length,
      3,
    )
  } finally {
    await view.unmount()
  }

  const member = await mount(
    <Credits
      balances={{ monthly: 0, purchased: 0 }}
      level="empty"
      packs={[]}
      isAdmin={false}
      autoTopUpEnabled={false}
      monthlyLimit={null}
      limitOptions={[]}
      onBuyPack={noOp}
      onUseOwnAI={noOp}
      onToggleAutoTopUp={noOp}
      onMonthlyLimitChange={noOp}
    />,
  )

  try {
    assert.equal(findButton(member.container, 'Buy credits'), undefined)
    assert.equal(member.container.querySelector('[role="switch"]'), null)
    assert.ok(
      member.container.textContent?.includes('Only administrators can change billing settings.'),
    )
  } finally {
    await member.unmount()
  }
})

test('no-free-person quote requires confirmation and the suspended plan state is visible', async () => {
  const onConfirm = mock(noOp)
  const addPerson = await mount(
    <AddPersonConfirmation quote={quote(6.25)} isAdmin onCancel={noOp} onConfirm={onConfirm} />,
  )

  try {
    assert.ok(
      addPerson.container.textContent?.includes('This plan has no free space for another person.'),
    )
    assert.ok(addPerson.container.textContent?.includes('$6.25'))
    const confirm = findButton(addPerson.container, 'Confirm adding a person')

    assert.ok(confirm)
    await act(async () => confirm.click())
    assert.equal(onConfirm.mock.calls.length, 1)
    await addPerson.render(
      <AddPersonConfirmation quote={null} isAdmin onCancel={noOp} onConfirm={noOp} />,
    )
    assert.equal(findButton(addPerson.container, 'Confirm adding a person')?.disabled, true)
  } finally {
    await addPerson.unmount()
  }

  const member = await mount(
    <AddPersonConfirmation quote={quote(6.25)} isAdmin={false} onCancel={noOp} onConfirm={noOp} />,
  )

  try {
    assert.ok(findButton(member.container, 'Cancel'))
    assert.equal(findButton(member.container, 'Confirm adding a person'), undefined)
    assert.ok(member.container.textContent?.includes('Only administrators can change the plan'))
  } finally {
    await member.unmount()
  }

  const suspended = await mount(
    <YourPlan
      plan={{
        audience: 'business',
        plan: 'cloud_ai',
        interval: 'month',
        paidSeats: 3,
        monthlyCreditsPerSeat: 500,
        periodStart: '2030-01-01',
        periodEnd: '2030-02-01',
        status: 'grace',
        paymentState: 'suspended',
        seatsUsed: 2,
        credits: { monthly: 20, purchased: 10 },
        keepUntil: '2030-02-14T14:45:00.000Z',
      }}
      isAdmin={false}
      onChangePlan={noOp}
      onAddPerson={noOp}
    />,
  )

  try {
    assert.ok(suspended.container.textContent?.includes('Suspended'))
    assert.ok(suspended.container.textContent?.includes('February 1, 2030'))
    assert.ok(suspended.container.textContent?.includes('Data kept until'))
    assert.ok(suspended.container.textContent?.includes('February 14, 2030'))
    const keptUntil = suspended.container.querySelector('time[datetime="2030-02-14T14:45:00.000Z"]')

    assert.ok(keptUntil?.textContent && /\d{1,2}:\d{2}/.test(keptUntil.textContent))
  } finally {
    await suspended.unmount()
  }
})

test('ending plans say when they end and credit-pack prices precede their actions', async () => {
  const ending = await mount(
    <YourPlan
      plan={{
        audience: 'business',
        plan: 'cloud',
        interval: 'month',
        paidSeats: 2,
        monthlyCreditsPerSeat: 100,
        periodStart: '2030-01-01',
        periodEnd: '2030-02-01',
        status: 'active',
        paymentState: 'ending',
        seatsUsed: 2,
        credits: { monthly: 20, purchased: 0 },
      }}
      isAdmin={false}
      onChangePlan={noOp}
      onAddPerson={noOp}
    />,
  )

  try {
    assert.ok(ending.container.textContent?.includes('Ends on'))
    assert.equal(ending.container.textContent?.includes('Renewal date'), false)
  } finally {
    await ending.unmount()
  }

  const credits = await mount(
    <Credits
      balances={{ monthly: 10, purchased: 0 }}
      level="normal"
      packs={[{ id: 'small', credits: 100, quote: quote(3.25) }]}
      isAdmin
      autoTopUpEnabled={false}
      monthlyLimit={null}
      limitOptions={[]}
      onBuyPack={noOp}
      onUseOwnAI={noOp}
      onToggleAutoTopUp={noOp}
      onMonthlyLimitChange={noOp}
    />,
  )

  try {
    const pack = credits.container.querySelector('li')
    const text = pack?.textContent ?? ''

    assert.ok(text.indexOf('$3.25') >= 0)
    assert.ok(text.indexOf('$3.25') < text.indexOf('Buy credits'))
  } finally {
    await credits.unmount()
  }
})

test('the business audience uses its own pt-BR translation and plan names stay consistent', async () => {
  const { planName } = await import('./preview-format')

  assert.equal(await textInLocale('Business|cloud audience', 'pt-BR'), 'Empresas')
  assert.equal(planName('cloud'), 'Cloud')
  assert.equal(planName('cloud_ai'), 'Cloud with AI')
})
