import '@fontsource-variable/nunito'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { cloudFixture } from './scenarios'

import type { CloudCustomerAnswer } from '../../shared/mexerica/cloud-customer.ts'

const params = new URLSearchParams(location.search)
const light = params.get('theme') === 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'en')
localStorage.setItem('atlas.theme', light ? 'light' : 'dark')
document.documentElement.classList.toggle('light', light)
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (params.get('style') === 'classic') document.documentElement.dataset.mexericaStyle = 'classic'

const { queryClient } = await import('../../src/lib/query/client')
const { preview, list } = cloudFixture(params)

Object.assign(window, {
  api: {
    boxListDevices: async () => list,
    atlasListTeamMembers: async () => [
      { id: 'person-1' },
      { id: 'person-2' },
      { id: 'person-3' },
      { id: 'person-4' },
    ],
    localRuntimeGetState: async () => null,
    onLocalRuntimeState: () => () => {},
  },
})

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
if (params.get('mode') === 'customer') {
  const { CloudCustomerSection } =
    await import('../../src/mexerica/cloud-customer/CloudCustomerSection')
  const offer = {
    revision: 'fixture-revision',
    currency: params.get('currency') === 'USD' ? 'USD' : 'BRL',
    amountMinor: 12345,
    audience: 'business' as const,
    people: 4,
    units: 2,
    maxPeople: 6,
    simulated: true,
  }
  const answer =
    params.get('scenario') === 'resume'
      ? {
          kind: 'subscription' as const,
          status: 'ended' as const,
          keepUntil: '2099-06-16T12:00:00.000Z',
          resumeOffer: offer,
        }
      : params.get('scenario') === 'ready'
        ? {
            kind: 'subscription' as const,
            status: 'active' as const,
            plan: {
              audience: 'business' as const,
              people: 4,
              interval: 'month' as const,
              units: 2,
            },
            computers: [{ deviceId: 'fixture-device-1' }, { deviceId: 'fixture-device-2' }],
          }
        : { kind: 'offer' as const, offer }
  let currentAnswer: CloudCustomerAnswer = answer
  const transport = {
    read: async (
      _teamId: string,
      selection?: { audience: 'personal' | 'business'; people: number },
    ) =>
      selection && currentAnswer.kind === 'offer'
        ? {
            kind: 'offer' as const,
            offer: { ...offer, audience: selection.audience, people: selection.people },
          }
        : currentAnswer,
    reserve: async () => {
      currentAnswer = {
        kind: 'subscription',
        status: 'awaitingPayment',
        purchase: { step: 'waiting_payment', paymentUrl: 'https://pay.example.test' },
      }

      return {
        purchase: { step: 'waiting_payment' as const, paymentUrl: 'https://pay.example.test' },
      }
    },
    resume: async () => ({
      purchase: { step: 'waiting_payment' as const, paymentUrl: 'https://pay.example.test' },
    }),
    notifyMe: async () => ({ subscribed: true }),
    removeNotification: async () => ({ subscribed: false }),
  }

  createRoot(root).render(
    <QueryClientProvider client={queryClient}>
      <main className="min-h-screen bg-appBg p-4 text-main md:p-8">
        <div className="mx-auto max-w-2xl">
          <CloudCustomerSection
            teamId="fixture-team"
            isAdmin
            transport={transport}
            openExternal={async () => {}}
            onOpenComputer={() => {}}
            onOpenSupport={() => {}}
          />
        </div>
      </main>
    </QueryClientProvider>,
  )
} else {
  const { BoxSection } = await import('../../src/views/settings/BoxSection')
  const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
  const { WorkspaceTabContext } = await import('../../src/hooks/useWorkspaceTab')

  createRoot(root).render(
    <QueryClientProvider client={queryClient}>
      <CurrentUserContext.Provider
        value={{ id: 'fixture', name: 'Demo', username: 'demo', email: 'demo@example.test' }}
      >
        <WorkspaceTabContext.Provider
          value={{ isActive: true, tabId: 'fixture', refreshKey: 0, pollTick: 0 }}
        >
          <main className="min-h-screen bg-appBg p-4 text-main md:p-8">
            <div className="mx-auto max-w-2xl">
              <BoxSection
                teamId="fixture-team"
                instances={[]}
                onSelect={() => {}}
                canCreate
                cloudFixture={preview}
              />
            </div>
          </main>
        </WorkspaceTabContext.Provider>
      </CurrentUserContext.Provider>
    </QueryClientProvider>,
  )
}
