import '@fontsource-variable/nunito'
import { createRoot } from 'react-dom/client'
import { useState } from 'react'

import { billingFixture } from './scenarios'

const params = new URLSearchParams(location.search)
const language = params.get('lang') ?? 'en'
const light = params.get('theme') === 'light'

localStorage.setItem('nuphos.locale', language)
localStorage.setItem('atlas.theme', light ? 'light' : 'dark')
document.documentElement.classList.toggle('light', light)
if (params.get('style') === 'classic') document.documentElement.dataset.mexericaStyle = 'classic'

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const { t } = await import('../../src/i18n')
const { AddPersonConfirmation, ChoosePlan, Credits, YourPlan } =
  await import('../../src/mexerica/billing')
const fixture = billingFixture(params)

document.title = t('Choose a plan')
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')

export function Fixture() {
  const [screen, setScreen] = useState(fixture.screen)
  const [audience, setAudience] = useState(fixture.audience)
  const [plan, setPlan] = useState(fixture.plan)
  const [interval, setInterval] = useState(fixture.interval)
  const [paidSeats, setPaidSeats] = useState(fixture.paidSeats)
  const [quote, setQuote] = useState(fixture.quote)
  const [monthlyLimit, setMonthlyLimit] = useState(fixture.monthlyLimit)
  const [autoTopUpEnabled, setAutoTopUpEnabled] = useState(false)
  const [lastAction, setLastAction] = useState('')

  const updateChoice = (update: () => void) => {
    update()
    setQuote(null)
    window.setTimeout(() => setQuote(fixture.updatedQuote), 300)
  }

  const tabs = [
    ['choose', t('Choose a plan')],
    ['plan', t('Your plan')],
    ['credits', t('Credits')],
    ['add-person', t('Add a person')],
  ] as const

  return (
    <main
      className="min-h-screen bg-appBg p-4 text-main md:p-8"
      data-team-name={fixture.teamName}
      data-example-people={fixture.people.join(', ')}
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <nav className="flex flex-wrap gap-2" aria-label={t('Plan')}>
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={screen === id}
              onClick={() => setScreen(id)}
              className="rounded-md border border-line-control px-3 py-2 text-[12px] text-secondary hover:bg-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-line-focus aria-pressed:bg-state-selected aria-pressed:text-main"
            >
              {label}
            </button>
          ))}
        </nav>

        <div data-testid="billing-screen" data-last-action={lastAction}>
          {screen === 'choose' && (
            <ChoosePlan
              audience={audience}
              plan={plan}
              interval={interval}
              paidSeats={paidSeats}
              quote={quote}
              isAdmin={fixture.isAdmin}
              onAudienceChange={(value) => updateChoice(() => setAudience(value))}
              onPlanChange={(value) => updateChoice(() => setPlan(value))}
              onIntervalChange={(value) => updateChoice(() => setInterval(value))}
              onPaidSeatsChange={(value) => updateChoice(() => setPaidSeats(value))}
              onConfirm={() => setScreen('plan')}
            />
          )}
          {screen === 'plan' && (
            <YourPlan
              plan={fixture.planSummary}
              isAdmin={fixture.isAdmin}
              onChangePlan={() => setScreen('choose')}
              onAddPerson={() => setScreen('add-person')}
            />
          )}
          {screen === 'credits' && (
            <Credits
              balances={fixture.planSummary.credits}
              level={fixture.creditLevel}
              packs={fixture.packs}
              isAdmin={fixture.isAdmin}
              autoTopUpEnabled={autoTopUpEnabled}
              monthlyLimit={monthlyLimit}
              limitOptions={fixture.limitOptions}
              onBuyPack={(id) => setLastAction(`buy:${id}`)}
              onUseOwnAI={() => setLastAction('use-own-ai')}
              onToggleAutoTopUp={setAutoTopUpEnabled}
              onMonthlyLimitChange={setMonthlyLimit}
            />
          )}
          {screen === 'add-person' && (
            <AddPersonConfirmation
              quote={fixture.addPersonQuote}
              isAdmin={fixture.isAdmin}
              onCancel={() => setScreen('plan')}
              onConfirm={() => setScreen('plan')}
            />
          )}
        </div>
      </div>
    </main>
  )
}

createRoot(root).render(<Fixture />)
