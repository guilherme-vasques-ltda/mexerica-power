// ?scene=full|empty|partial|reconnect|down|two|slack|readonly|late|restarted|gap|recovering|comment|commentreadonly|commentlate, ?page=connectors, ?theme=light|dark, ?locale=pt-BR
// Every person, task and message here is invented.
import { createRoot } from 'react-dom/client'

import type { InboxMark, PersonalInbox } from '../../shared/mexerica/personal-inbox'

const params = new URLSearchParams(location.search)
const scene = params.get('scene') ?? 'full'
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
document.documentElement.classList.add(theme)

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const account = (id: string, source: 'slack' | 'asana', name: string) => ({
  id,
  source,
  name,
  person: 'Ana Prado',
  workspace: source === 'slack' ? 'Padaria Sol' : 'Entregas',
  status: 'active' as 'active' | 'reconnect',
  coverage: 'complete' as 'complete' | 'partial' | 'unavailable',
  checkedAt: ago(1),
})
const asana = account('a1', 'asana', 'ana@example.com')
const slack = account('s1', 'slack', 'ana · Padaria Sol')
const items: PersonalInbox['items'] = [
  {
    key: 'a1:1',
    accountId: 'a1',
    source: 'asana',
    reasons: ['assigned'],
    title: 'Conferir o pedido de farinha de sábado',
    place: 'Compras',
    at: ago(12),
    version: 1,
    due: { date: '2027-01-04' },
    url: 'https://app.asana.com/0/1/1',
    read: false,
  },
  {
    key: 's1:2',
    accountId: 's1',
    source: 'slack',
    reasons: ['mention'],
    title: 'Ana, o forno novo chega às 14h?',
    place: '#entregas',
    person: 'Marina',
    at: ago(48),
    version: 1,
    url: 'https://padaria.slack.com/archives/C1/p2',
    read: false,
  },
  {
    key: 'a1:3',
    accountId: 'a1',
    source: 'asana',
    reasons: ['comment'],
    title: 'Cardápio de janeiro',
    place: 'Loja',
    at: ago(60 * 26),
    version: 2,
    url: 'https://app.asana.com/0/1/3',
    read: true,
  },
]
const thread = (
  n: number,
  over: Partial<PersonalInbox['items'][number]>,
): PersonalInbox['items'][number] => ({
  key: `s1:C${n}:${n}`,
  accountId: 's1',
  source: 'slack',
  reasons: ['mention'],
  title: '#entregas',
  place: '',
  person: 'Marina Lopes',
  at: ago(n * 20),
  version: n,
  url: `https://padaria.slack.com/archives/C${n}/p${n}`,
  read: false,
  following: false,
  ...over,
})
const threads = [
  thread(1, { title: '@ana o forno novo chega às 14h?', place: '#entregas' }),
  thread(2, {
    title: 'Fechei a lista de quinta, falta só o fermento.',
    place: '#compras',
    person: 'Caio Reis',
    reasons: ['mention', 'following'],
    following: true,
  }),
  thread(3, { title: 'Pode confirmar o horário?', place: '#loja', read: true }),
]
const lacking = (recovering: boolean, truncated: boolean) => ({
  ...slack,
  coverage: 'partial' as const,
  gap: { from: ago(60 * 27), to: ago(35), recovering, truncated },
})
const scenes: Record<string, Omit<PersonalInbox, 'sources'>> = {
  slack: { accounts: [slack], items: threads },
  readonly: { accounts: [slack], items: threads },
  late: { accounts: [slack], items: threads },
  recovering: { accounts: [lacking(true, false)], items: threads },
  gap: { accounts: [lacking(false, true)], items: threads },
  // What a restart of the server leaves: the channel and the person, with no excerpt.
  restarted: {
    accounts: [{ ...slack, coverage: 'partial' }],
    items: [thread(1, {}), thread(2, { title: '#compras', person: 'Caio Reis' })],
  },
  full: { accounts: [asana, slack], items },
  comment: { accounts: [asana], items: [items[0]!, items[2]!] },
  commentreadonly: { accounts: [asana], items: [items[0]!, items[2]!] },
  commentlate: { accounts: [asana], items: [items[0]!, items[2]!] },
  empty: { accounts: [asana, slack], items: [] },
  partial: { accounts: [{ ...asana, coverage: 'partial' }, slack], items },
  reconnect: {
    accounts: [{ ...asana, status: 'reconnect', coverage: 'unavailable' }, slack],
    items: items.filter((item) => item.source === 'slack'),
  },
  down: { accounts: [], items: [] },
  two: {
    accounts: [asana, account('a2', 'asana', 'ana@padaria.example')],
    items: [items[0]!, { ...items[2]!, key: 'a2:3', accountId: 'a2' }],
  },
}
let inbox: PersonalInbox = {
  sources: [
    { source: 'slack', available: true, canReply: true, followsLinks: true },
    { source: 'asana', available: true, canReply: true },
  ],
  ...(scenes[scene] ?? scenes.full!),
}

if (params.get('accounts') === '2')
  inbox = {
    ...inbox,
    accounts: [slack, account('s2', 'slack', 'ana.prado · Moinho Azul Distribuidora')],
  }
const { applyMark } = await import('../../src/mexerica/personal-inbox/view')
const known: Record<string, unknown> = {
  mexericaPersonalInboxList: async () => {
    if (scene === 'down') throw new Error('offline')

    return inbox
  },
  mexericaPersonalInboxMark: async (_team: string, mark: InboxMark) => {
    inbox = applyMark(inbox, mark)
  },
  mexericaPersonalInboxFollow: async (
    _team: string,
    _account: string,
    key: string,
    following: boolean,
  ) => {
    inbox = {
      ...inbox,
      items: inbox.items.map((item) => (item.key === key ? { ...item, following } : item)),
    }
  },
  mexericaPersonalInboxFollowLink: async () => ({ error: 'personal_inbox_link_private' }),
  mexericaPersonalInboxAckGap: async () => undefined,
  mexericaPersonalInboxContext: async () => ({
    entries: [{ id: '1', person: 'Marina', text: 'Confirma até quinta, por favor.', at: ago(50) }],
    partial: false,
    // ?scene=slack can reply; readonly has not allowed it yet; late never answers. The same for
    // comment, commentreadonly and commentlate on Asana.
    ...(scene.startsWith('comment') && {
      reply: {
        as: 'ana@example.com',
        place: '',
        shared: false,
        allowed: scene !== 'commentreadonly',
      },
    }),
    ...(['slack', 'readonly', 'late'].includes(scene) && {
      reply: {
        as: 'ana · Padaria Sol',
        place: '#entregas',
        person: 'Marina Lopes',
        shared: true,
        allowed: scene !== 'readonly',
      },
    }),
  }),
  mexericaPersonalInboxReply: async () => ({
    state: scene.endsWith('late') ? 'unknown' : 'sent',
  }),
  mexericaPersonalInboxCheckReply: async () => ({ state: 'unknown', canResolve: true }),
  mexericaPersonalInboxResolveReply: async (_t: string, _o: string, sent: boolean) =>
    sent ? { state: 'sent' } : { state: 'failed', reason: 'not_found' },
  mexericaPersonalInboxStart: async () => undefined,
  mexericaPersonalInboxDisconnect: async () => ({ revoked: true }),
  agentListChannelMentions: async () => ({ mentions: [] }),
  agentListConversations: async () => ({ conversations: [] }),
  getMe: async () => ({ id: 'ana', name: 'Ana Prado' }),
}

Object.assign(window, {
  api: new Proxy(known, {
    get: (all, key: string) =>
      all[key] ?? (key.startsWith('on') ? () => () => undefined : async () => []),
  }),
})
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../src/lib/query/client')
const { InboxView } = await import('../../src/views/InboxView')
const { PersonalInboxPage } = await import('../../src/mexerica/personal-inbox/PersonalInboxPage')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <ToastProvider>
        <main className="flex h-screen flex-col bg-main">
          {params.get('page') === 'connectors' ? (
            <PersonalInboxPage teamId="team" />
          ) : (
            <InboxView teamId="team" refreshKey={0} onOpenConversation={() => {}} />
          )}
        </main>
      </ToastProvider>
    </ThemeProvider>
  </QueryClientProvider>,
)
