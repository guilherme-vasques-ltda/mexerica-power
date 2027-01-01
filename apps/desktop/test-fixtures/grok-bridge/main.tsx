// The Grok connection of a chat, with made-up data, for screenshots:
// vite --config vite.grok-bridge-preview.config.mjs; ?theme=dark, ?lang=en,
// ?state=setup (just connected, value offered once) | waiting (the chat with the hint) | seen | expired,
// and the routine that wakes Grok: bell-form (step 6 to fill) | bell-on | bell-off | failed | rung | missed | missed-chat;
// Capy and Devin: capy-key | capy-refused | capy-pick | devin-key (the dialog), capy-page | capy-failed
// (the page) | capy-chat | capy-stopped-chat (the chat) | capy-stopped (the page); Muse: muse-setup | muse-seen (the page) | muse-chat |
// muse-link (by link); Dots: dots-setup | dots-seen | dots-new (asks for a new address) | dots-chat |
// dots-missed (did not come at a check-in time); the sample question on the page: test-new | test-notice |
// test-pickup | test-done | test-other (Grok, another answer) | muse-test-done | dots-test-expired; ?style=classic for the Classic style.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { BridgeLink } from '../../shared/mexerica/bot-bridge'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const view = params.get('state') ?? 'setup'
// The chat below the page, for a state that also shows there.
const state = view === 'missed-chat' ? 'missed' : view

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
document.documentElement.classList.add(theme)

const channel = '33333333-3333-4333-8333-333333333333'
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
const requestId = '55555555-5555-4555-8555-555555555555'
const testStep = /(?:^|-)test-(\w+)$/u.exec(state)?.[1]
const testGrant = (linkId: string) => {
  if (!testStep) return {}
  const answered = testStep === 'done' || testStep === 'other'
  const fetched = testStep === 'pickup' || answered

  return {
    lastCheckInAt: minutesAgo(fetched ? 3 : 40),
    receipts:
      testStep === 'new'
        ? []
        : [
            {
              requestId,
              linkId,
              createdAt: minutesAgo(5),
              expiresAt: minutesAgo(testStep === 'expired' ? 1 : -25),
              state: answered
                ? ('answered' as const)
                : testStep === 'expired'
                  ? ('expired' as const)
                  : fetched
                    ? ('claimed' as const)
                    : ('pending' as const),
              ...(state.startsWith('test-') && { noticeAcceptedAt: minutesAgo(4) }),
              ...(fetched && { fetchedAt: minutesAgo(3) }),
              ...(answered && { answeredAt: minutesAgo(2) }),
            },
          ],
  }
}
const link: BridgeLink = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Grok',
  account: 'Grok',
  provider: 'Grok Bot' as const,
  activation: 'manual' as const,
  seenAt: state === 'setup' ? null : minutesAgo(2),
  expiresAt:
    state === 'expired' ? minutesAgo(5) : new Date(Date.now() + 30 * 86_400_000).toISOString(),
  renews: true,
  bell:
    state === 'bell-on' ||
    state.startsWith('test-') ||
    state === 'bell-off' ||
    state === 'failed' ||
    state === 'rung' ||
    state === 'missed'
      ? {
          configured: true as const,
          on: state !== 'bell-off',
          host: 'grok.com',
          state:
            state === 'bell-off' ? 'off' : state === 'rung' || state === 'missed' ? state : 'idle',
          notifiedAt: minutesAgo(1),
          ...(state === 'failed' ? { failed: 'rejected' as const } : {}),
        }
      : { configured: false as const },
  conversations: [
    {
      channel,
      kind: 'direct' as const,
      waiting: state === 'waiting' || state === 'rung' || state === 'missed',
      ...testGrant('11111111-1111-4111-8111-111111111111'),
    },
  ],
}

const agent = /^(capy|devin)-/u.test(state)
const recentCheckIn = minutesAgo(6)
const museLink: BridgeLink = {
  ...link,
  name: 'Muse',
  account: 'Muse',
  provider: 'Muse',
  providerId: 'muse',
  wake: 'poll',
  bell: undefined,
  seenAt: state === 'muse-setup' ? null : recentCheckIn,
  conversations: [
    {
      channel,
      kind: 'direct',
      waiting: state === 'muse-chat',
      lastCheckInAt: state === 'muse-seen' ? recentCheckIn : undefined,
      ...testGrant(link.id),
    },
  ],
}
// Leave a full day of default check-in times after the last visit, even overnight.
const dotsCheckIn = state === 'dots-missed' ? minutesAgo(25 * 60) : recentCheckIn
const dotsLink: BridgeLink = {
  ...museLink,
  id: '1a2b3c4d-1111-4111-8111-111111111111',
  name: 'Dots',
  account: 'Dots',
  provider: 'Dots',
  providerId: 'dots',
  seenAt: state === 'dots-setup' ? null : dotsCheckIn,
  conversations: [
    {
      channel,
      kind: 'direct',
      waiting: state === 'dots-chat',
      lastCheckInAt: state === 'dots-seen' || state === 'dots-missed' ? dotsCheckIn : undefined,
      ...testGrant('1a2b3c4d-1111-4111-8111-111111111111'),
    },
  ],
}
const agentLink: BridgeLink = {
  ...link,
  name: 'Mexerica Powers',
  account: 'Capy',
  provider: 'Capy',
  providerId: 'capy',
  wake: 'api',
  bell: undefined,
  agent: {
    reading: state === 'capy-chat' || state === 'capy-stopped-chat',
    ...(state === 'capy-failed' ? { failed: 'unauthorized' as const } : {}),
    ...(state.startsWith('capy-stopped') ? { stopped: true } : {}),
  },
  conversations: [{ channel, kind: 'direct' as const, waiting: false }],
}
const captains = [
  {
    id: 'jam_1',
    name: 'Mexerica Powers',
    description: 'Cuida do app Mexerica: Desktop, iPhone e servidor.',
  },
  { id: 'jam_2', name: 'Docs', description: 'Mantém o docs.mexerica.app em dia.' },
  { id: 'jam_3', name: 'Site', description: 'Landing pages e SEO do mexerica.app.' },
]
const bridge = async (_team: string, op: { kind: string }) => {
  if (state === 'capy-refused') throw new Error('Chave recusada.')
  if (op.kind === 'agent-status')
    return [
      { provider: 'capy', connected: state === 'capy-pick' },
      { provider: 'devin', connected: false },
    ]
  if (op.kind === 'agent-remotes') return captains
  if (op.kind === 'list') return [{ ...agentLink, agent: { reading: false, remote: 'jam_2' } }]
  if (op.kind === 'capabilities')
    return {
      providers: [
        { id: 'grok', wake: 'bell' },
        { id: 'muse', wake: 'poll' },
        { id: 'dots', wake: 'poll' },
      ],
      agents: [],
      privateAddress: state === 'muse-link' || state.startsWith('dots-') ? ['muse', 'dots'] : [],
      schedule: true,
      ...(testStep && { delivery: 1, requestReceipts: 1 }),
    }
  if (op.kind === 'receipts') return { receipts: [] }
  if (op.kind === 'rotate') return { credential: 'y'.repeat(43) }

  throw new Error('preview')
}

Object.assign(window, {
  api: {
    apiUrlSync: () => 'https://api.exemplo.test',
    mexericaOpenBotSetup: async () => {},
    mexericaBotBridge: bridge,
  },
})
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (params.get('style') === 'classic')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
const { queryClient } = await import('../../src/lib/query/client')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { Preview } = await import('./Preview')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { keepFreshCredential } = await import('../../src/mexerica/bot-bridge/freshCredential')

if (['setup', 'muse-setup', 'muse-link', 'dots-setup'].includes(state))
  keepFreshCredential(channel, state === 'dots-setup' ? dotsLink.id : link.id, 'x'.repeat(43))

if (testStep && testStep !== 'new') {
  const { keepSentTest } = await import('../../src/mexerica/bot-bridge/roundTrip')

  for (const { id } of [link, dotsLink])
    keepSentTest('a'.repeat(24), 'b'.repeat(24), id, {
      requestId,
      expected: 'POMAR 86',
    })
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={{ id: 'b'.repeat(24) } as never}>
      <ToastProvider>
        <Preview
          channel={channel}
          link={
            agent
              ? agentLink
              : state.startsWith('muse-')
                ? museLink
                : state.startsWith('dots-')
                  ? dotsLink
                  : link
          }
          state={view}
          messages={
            testStep === 'done' || testStep === 'other'
              ? [
                  {
                    id: `bridge-reply-${requestId}`,
                    role: 'user',
                    parts: [
                      {
                        type: 'text',
                        text: testStep === 'done' ? 'POMAR 86' : 'Oi! Em que posso ajudar hoje?',
                      },
                    ],
                  } as never,
                ]
              : []
          }
        />
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
