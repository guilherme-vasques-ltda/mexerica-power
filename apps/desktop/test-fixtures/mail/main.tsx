// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { buildAtlasError } from '../../electron/atlas/error'

import type {
  Draft,
  MailAccount,
  MailFolder,
  MailOp,
  Message,
  MessageSummary,
} from '../../shared/mexerica/mail-contract'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const scene = params.get('scene')
const { applyStyle } = await import('../../src/mexerica/theme/style')

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)
applyStyle(params.get('style') === 'classic' ? 'classic' : 'mexerica')

const { MailPage } = await import('../../src/mexerica/mail/MailPage')
const { queryClient } = await import('../../src/lib/query/client')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const labels = scene === 'labels'
const accounts: MailAccount[] = [
  {
    id: 'work',
    provider: labels ? 'gmail' : 'imap',
    address: 'ana@example.com',
    displayName: 'Ana Prado',
    color: 'orange',
    status: 'connected',
  },
  {
    id: 'home',
    provider: 'imap',
    address: 'ana.prado@example.test',
    displayName: 'Ana',
    color: 'blue',
    status: 'connected',
  },
].slice(0, params.get('accounts') === '1' ? 1 : 2) as MailAccount[]

const folders: MailFolder[] = [
  { path: 'INBOX', name: 'INBOX', role: 'inbox', unread: 2 },
  { path: 'Sent', name: 'Sent', role: 'sent', unread: 0 },
  { path: 'Drafts', name: 'Drafts', role: 'drafts', unread: 0 },
  { path: 'Archive', name: 'Archive', role: 'archive', unread: 0 },
  { path: 'Junk', name: 'Junk', role: 'junk', unread: 1 },
  { path: 'Trash', name: 'Trash', role: 'trash', unread: 0 },
  { path: 'Notas fiscais', name: 'Notas fiscais', role: 'other', unread: 0 },
]

/** Gmail writes a nested label as "Parent/Child"; every one keeps its own id. */
const nested: MailFolder[] = [
  { path: 'L1', name: 'Projetos', role: 'other', unread: 1 },
  { path: 'L2', name: 'Projetos/2026', role: 'other', unread: 0 },
  { path: 'L3', name: 'Projetos/2026/Recibos', role: 'other', unread: 3 },
  { path: 'L4', name: 'Clientes/Ana/Recibos', role: 'other', unread: 0 },
]

const at = (daysAgo: number, hour: number) => {
  const date = new Date()

  date.setDate(date.getDate() - daysAgo)
  date.setHours(hour, 12, 0, 0)

  return date.toISOString()
}
const mail = (
  accountId: string,
  id: string,
  name: string,
  address: string,
  subject: string,
  date: string,
  patch: Partial<MessageSummary> = {},
): MessageSummary => ({
  id,
  accountId,
  from: [{ name, address }],
  to: [{ name: 'Ana Prado', address: 'ana@example.com' }],
  subject,
  date,
  read: true,
  starred: false,
  answered: false,
  hasAttachments: false,
  ...patch,
})

let messages: MessageSummary[] = [
  mail('work', 'm1', 'Bruno Lima', 'bruno@example.com', 'Proposta do projeto Pomar', at(0, 9), {
    read: false,
    hasAttachments: true,
  }),
  mail('home', 'm2', 'Clara Nunes', 'clara@example.test', 'Almoço no sábado', at(0, 8), {
    read: false,
  }),
  mail('work', 'm3', 'Loja Horizonte', 'news@example.com', 'Novidades da semana', at(1, 17)),
  mail(
    'work',
    'm4',
    'Davi Rocha',
    'davi@example.com',
    'Ata da reunião de planejamento',
    at(2, 11),
    {
      starred: true,
      answered: true,
    },
  ),
  mail('home', 'm5', 'Condomínio Ipê', 'aviso@example.test', 'Manutenção do elevador', at(4, 15), {
    hasAttachments: true,
  }),
]

const html =
  '<h2 style="margin:0 0 8px">Novidades da semana</h2>' +
  '<p>Olá, Ana. Separamos as ofertas desta semana para você.</p>' +
  '<p style="padding:32px;background:#f1f1f1;text-align:center;color:#555">[imagem da campanha]</p>' +
  '<p><a href="https://example.com/ofertas">Ver as ofertas</a></p>'

function full(op: Extract<MailOp, { kind: 'message' }>): Message {
  const summary = messages.find((item) => item.id === op.messageId)!
  const promo = summary.id === 'm3'

  return {
    ...summary,
    cc: summary.id === 'm1' ? [{ name: 'Davi Rocha', address: 'davi@example.com' }] : [],
    replyTo: [],
    text: 'Oi, Ana.\n\nSegue a proposta do projeto Pomar, com o cronograma e os valores que combinamos.\nPode olhar até sexta?\n\nObrigado,\nBruno',
    html: promo ? html : null,
    blockedImages: promo && !op.images ? 2 : 0,
    truncated: false,
    attachments: summary.hasAttachments
      ? [{ id: 'f1', name: 'proposta-pomar.pdf', type: 'application/pdf', bytes: 248_000 }]
      : [],
  }
}

let active = scene !== 'off'
let linked: MailAccount[] =
  scene === 'connect' ||
  scene === 'google' ||
  scene === 'microsoft' ||
  scene === 'gmail' ||
  scene === 'gmail-none'
    ? []
    : scene === 'gmail-again'
      ? [{ ...accounts[0], provider: 'gmail', address: 'ana@example.com', status: 'reconnect' }]
      : scene === 'google-account'
        ? [{ ...accounts[0], provider: 'gmail', direct: ['read'] }]
        : scene === 'microsoft-account'
          ? [{ ...accounts[0], provider: 'outlook', direct: ['read'] }]
          : accounts
/** A draft the server keeps back: it may have gone out, or it is going out now. */
const kept: Draft = {
  id: 'd1',
  accountId: 'work',
  to: [{ name: 'Bruno Lima', address: 'bruno@example.com' }],
  cc: [],
  bcc: [],
  subject: 'Re: Proposta do projeto Pomar',
  text: 'Oi, Bruno. Li a proposta e está ótima.',
  isReply: true,
  attachments: [],
  state: scene === 'sending' ? 'sending' : 'uncertain',
  revision: 1,
  digest: 'a'.repeat(64),
  updatedAt: at(0, 9),
}
let draft: Draft | null = scene === 'sending' || scene === 'uncertain' ? kept : null
const gmail = scene?.startsWith('gmail')
const state = () => ({
  mail: {
    version: 1,
    providers: gmail || scene === 'google-account' ? ['imap', 'gmail'] : ['imap'],
    features: ['forward', 'search'],
    signIn: scene?.startsWith('google')
      ? ['gmail']
      : scene?.startsWith('microsoft')
        ? ['outlook']
        : [],
  },
  active,
})

function answer(op: MailOp): unknown {
  switch (op.kind) {
    case 'state':
      return state()
    case 'activate':
      active = true

      return state()
    case 'accounts':
      return { accounts: linked }
    case 'followUps':
      return op.body.action === 'list' ? { items: [] } : { ok: true }
    case 'gmailChoices':
      return { addresses: scene === 'gmail' ? ['ana@example.com', 'loja@example.com'] : [] }
    case 'connectGmail':
    case 'connect':
      linked = accounts

      return { account: accounts[0] }
    case 'folders':
      return { folders: labels ? [...folders, ...nested] : folders }
    case 'messages':
      if (op.q?.includes('has:') && op.accountId === 'work')
        throw buildAtlasError('No', 'mail_search_unsupported')

      return {
        messages:
          op.folder === 'INBOX' ? messages.filter((item) => item.accountId === op.accountId) : [],
        nextCursor: null,
      }
    case 'message':
      return { message: full(op) }
    case 'act':
      if (op.action === 'archive' || op.action === 'trash')
        messages = messages.filter((item) => !op.messageIds.includes(item.id))

      return undefined
    case 'drafts':
      return { drafts: draft ? [draft] : [] }
    case 'reopen':
      draft = { ...kept, state: 'draft', revision: 2 }

      return { draft }
    case 'createDraft':
    case 'forward':
    case 'updateDraft':
      if (scene === 'limit') throw buildAtlasError('Too many drafts', 'mail_draft_limit')
      draft = {
        ...op.body,
        id: 'd1',
        isReply: op.kind !== 'forward' && Boolean(op.body.replyTo),
        attachments:
          op.kind === 'forward'
            ? [{ id: 'f1', name: 'proposta-pomar.pdf', type: 'application/pdf', bytes: 248_000 }]
            : (draft?.attachments ?? []),
        state: 'draft',
        revision: (draft?.revision ?? 0) + 1,
        digest: 'a'.repeat(64),
        updatedAt: new Date().toISOString(),
      }

      return { draft, leftOut: scene === 'large' ? ['fotos-do-evento.zip'] : [] }
    case 'deleteDraft':
      draft = null

      return undefined
    case 'send':
      draft = null

      return { state: 'sent', rejected: [], savedToSent: true }
    case 'deactivate':
      active = false

      return state()
    case 'leaveSignIn':
    case 'updateAccount':
    case 'removeAccount':
    case 'removeAttachment':
      return undefined
  }
}

Object.assign(window, {
  api: {
    mexericaMail: async (_user: string, _team: string, op: MailOp) => answer(op),
    mexericaMailSignIn: async () => undefined,
    onMailSignIn: () => () => undefined,
  },
})

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <div className="flex flex-col bg-appBg text-main" style={{ height: '100vh' }}>
        <MailPage teamId="demo" userId="demo" />
      </div>
    </ToastProvider>
  </QueryClientProvider>,
)
