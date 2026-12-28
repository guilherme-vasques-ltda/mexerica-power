// A Bot's page in the chat with made-up data: vite --config vite.prototype-card-preview.config.mjs
// ?theme=dark, ?lang=en, ?state=saved|missing|other, ?web=off|new|private|link|old|full.
// ?screen=preview compares the published v1 and the latest v2.
// ?screen=pages shows Settings › My pages, with ?list=empty|error|full, ?bot=archived and
// ?server=old. Nothing leaves this page.
import '@fontsource-variable/nunito'

import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { Message } from '../../src/components/agent/panel/model'
import type { ToolPart } from '../../src/components/agent/panel/parts'
import type { BotStorageOp } from '../../src/mexerica/files/contract'
import type { ListedPage, OnlinePage, PagesOp } from '../../shared/mexerica/pages'

const params = new URLSearchParams(location.search)
const state = params.get('state') ?? 'saved'
const web = params.get('web') ?? 'new'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
document.documentElement.classList.add(params.get('theme') === 'dark' ? 'dark' : 'light')

const row = (name: string) =>
  `<li><b>${name}</b><button class=a>Continua</button><button class=b>Depois</button></li>`
const content = `<!doctype html><style>body{font:28px system-ui;margin:0;padding:48px 64px;background:#faf8f2;color:#1f3a34}
h1{margin:0 0 28px;font-size:52px}ul{list-style:none;margin:0;padding:0;display:grid;gap:14px}
li{display:flex;gap:14px;align-items:center;background:#fff;border-radius:16px;padding:20px 28px}b{flex:1}
button{font:inherit;border:0;border-radius:99px;padding:10px 28px}.a{background:#d9f0dd}.b{background:#fbeac8}</style>
<h1>Prioridades do trimestre</h1><ul>${['Busca por projeto', 'Calendário da equipe', 'Alertas por e-mail'].map(row).join('')}</ul>`
const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))
const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
const calls: unknown[] = []
let versions = state === 'missing' ? [] : [{ version: 1, sha256 }]

const online = (shows: number, version: number, visibility: OnlinePage['visibility']) => ({
  id: 'p1',
  slug: 'prioridades-do-trimestre-4f1c9a',
  url: 'https://prioridades-do-trimestre-4f1c9a.mexerica.page/',
  title: 'Prioridades do trimestre',
  visibility,
  version,
  shows,
})
let page: OnlinePage | null = ['private', 'link', 'old'].includes(web)
  ? online(web === 'old' ? 0 : 1, 1, web === 'private' ? 'private' : 'link')
  : null

const active =
  params.get('bot') === 'archived' ? { id: 'b2', title: 'Nina' } : { id: 'b1', title: 'Lia' }
const list = params.get('list')
const lifecycle = list === 'lifecycle'
const listed = (title: string, slug: string, days: number, latest: number): ListedPage => ({
  ...online(1, 1, days % 2 ? 'link' : 'private'),
  id: slug,
  slug,
  url: `https://${slug}.mexerica.page/`,
  title,
  updatedAt: new Date(Date.now() - days * 86_400_000).toISOString(),
  ...(lifecycle ? { expiresAt: Math.floor(Date.now() / 1000) + (2 - days) * 86_400 } : {}),
  origin: latest
    ? {
        teamId: 't1',
        botId: 'b1',
        artifactId: slug,
        latest,
        fileId: slug,
        ...(params.get('server') === 'old'
          ? {}
          : { latestFileId: latest === 1 ? slug : `${slug}-v${String(latest)}` }),
      }
    : null,
})
let mine =
  list === 'empty'
    ? []
    : [
        listed('Prioridades do trimestre', 'prioridades-do-trimestre-4f1c9a', 0, 1),
        listed('Simulador de orçamento da equipe', 'simulador-de-orcamento-77ab01', 1, 2),
        listed('Cronograma', 'cronograma-0d2e44', 12, 0),
      ]

const known: Record<string, (...args: never[]) => unknown> = {
  apiUrlSync: () => 'https://paginas.exemplo.test',
  mexericaStorageCapabilities: async () => ({
    botStorage: true,
    shared: false,
    quota: false,
    pages: web !== 'off',
  }),
  mexericaBotStorage: async (_team: string, _bot: string, op: BotStorageOp) => {
    calls.push(op.kind)
    if (op.kind === 'savePage') versions = [{ version: 1, sha256 }]
    if (op.kind === 'handPage') {
      calls.push(op)

      return { artifactId: op.artifactId, fileId: 'f2' }
    }

    return versions
  },
  mexericaPages: async (op: PagesOp) => {
    calls.push(op.kind === 'publish' ? { ...op, html: op.html.length } : op)
    if (op.kind === 'list') {
      if (list === 'error') throw new Error('x')

      return {
        used: list === 'full' ? 10 : 3,
        limit: 10,
        renewsAt: '2027-01-01T03:00:00.000Z',
        pages: mine,
        ...(lifecycle ? { erasesDrive: true as const } : {}),
        ...(params.get('server') === 'old' ? {} : { handsOver: true as const }),
      }
    }
    if (op.kind === 'delete') mine = mine.filter(({ id }) => id !== op.id)
    if (op.kind === 'renew')
      mine = mine.map((item) =>
        item.id === op.id
          ? { ...item, expiresAt: Math.floor(Date.now() / 1000) + 30 * 86_400 }
          : item,
      )
    if (op.kind === 'rename')
      mine = mine.map((item) => (item.id === op.id ? { ...item, title: op.title } : item))
    if (op.kind === 'visibility')
      mine = mine.map((item) => (item.id === op.id ? { ...item, visibility: op.visibility } : item))
    if (op.kind === 'publication') return web === 'off' ? null : { used: 3, limit: 10, page }
    if (op.kind === 'open')
      return `https://paginas.exemplo.test/mexerica-pages/open#${op.slug}.codigo`
    if (web === 'full')
      throw new Error(
        `__ATLAS_API_ERROR__${JSON.stringify({ code: 'pages_monthly_limit', message: 'x', status: 409 })}`,
      )
    if (op.kind === 'publish')
      page = online(1, (page?.version ?? 0) + 1, page?.visibility ?? 'private')
    if (op.kind === 'visibility' && page) page = { ...page, visibility: op.visibility }

    return null
  },
  mexericaBotStorageBytes: async (team: string, bot: string, file: string) => {
    calls.push({ kind: 'read', team, bot, file })

    return new TextEncoder().encode(content)
  },
  agentListConversations: async () => ({
    conversations: [
      { sessionId: active.id, title: active.title, teamId: 't1', isOwner: true, avatar: 'a' },
      {
        sessionId: 'c1',
        kind: 'channel',
        title: active.title,
        teamId: 't1',
        isOwner: true,
        faces: [{ id: active.id, agent: true }],
      },
    ],
    nextCursor: null,
  }),
  agentGetConversation: async () => ({
    sessionId: 'c1',
    teamId: 't1',
    kind: 'channel',
    isOwner: true,
    owner: { id: 'u1' },
    generalAccess: 'none',
    readOnly: false,
    faces: [{ id: active.id, agent: true }],
    agentSessionIds: [active.id],
  }),
  mexericaStagePage: async (id: string, html: Uint8Array) => {
    calls.push({ kind: 'attach', files: [[`${id}.html`, html.byteLength]] })

    return { id: 'batch', files: [`${id}.html`] }
  },
  mexericaFinishPage: async () => {},
  mexericaBotPageLink: async (...args: unknown[]) => {
    calls.push(args)

    return 'https://paginas.exemplo.test/mexerica-storage/objects/abc'
  },
}

Object.assign(window, {
  fixtureCalls: calls,
  api: new Proxy(known, {
    get: (target, name: string) => target[name] ?? (() => Promise.resolve(null)),
  }),
})
await import('../../src/index.css')
const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { ArtifactToolPart } = await import('../../src/components/agent/artifacts/ArtifactCard')
const { MyPages } = await import('../../src/mexerica/pages/MyPages')
const { usePublishSessionArtifacts } =
  await import('../../src/components/agent/artifacts/useSessionArtifacts')

const { RevisionButtons } = await import('../../src/mexerica/prototypes/RevisionButtons')
const { BrowserCommentBox } = await import('../../src/views/browser/BrowserCommentBox')
const { ArtifactFrame } = await import('../../src/components/agent/artifacts/ArtifactFrame')
const { useState } = await import('react')

function Preview() {
  const [revision, setRevision] = useState(1)
  const [marked, setMarked] = useState(false)

  return (
    <div className="relative mx-auto max-w-[960px]">
      <div className="flex flex-wrap items-center gap-2 bg-surface-panel px-3 py-1 text-xs text-secondary">
        <RevisionButtons
          revision={revision}
          disabled={marked}
          change={(next) => setRevision(next.version)}
          options={{ published: 1, online: { version: 1, sha256 }, latest: { version: 2, sha256 } }}
        />
      </div>
      <div style={{ height: 480 }}>
        <ArtifactFrame
          html={revision === 1 ? content : content.replace('Calendário da equipe', 'Agenda')}
          title="Prioridades"
          className="h-full w-full"
          onClickTarget={() => setMarked(true)}
        />
      </div>
      {marked && (
        <BrowserCommentBox
          version={revision}
          rect={{ x: 100, y: 170, width: 200, height: 45 }}
          onCancel={() => setMarked(false)}
          onSave={(note) => calls.push({ note, revision })}
        />
      )}
    </div>
  )
}

const output = { drive: { botId: 'b1', result: 'Saved in your Drive as version 1.' } }
const part = {
  type: 'tool',
  toolName: 'render_artifact',
  toolCallId: 'call-1',
  state: 'output-available',
  input: { artifactId: 'prioridades', title: 'Prioridades do trimestre', kind: 'html', content },
  output: state === 'other' ? {} : output,
} as unknown as ToolPart
const messages = [{ id: 'm1', role: 'assistant', parts: [part] }] as unknown as Message[]

export function Chat() {
  usePublishSessionArtifacts('chat-1', messages)

  return (
    <ArtifactToolPart
      part={part}
      now={0}
      teamId="t1"
      onOpen={(href) => {
        calls.push(href)

        return true
      }}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <CurrentUserContext.Provider value={{ id: 'u1' } as never}>
        <main className="min-h-screen bg-surface-sheet p-8 text-main">
          {params.get('screen') === 'preview' ? (
            <Preview />
          ) : params.get('screen') === 'pages' ? (
            <div className="mx-auto max-w-[760px]">
              <MyPages onOpenConversation={(...args) => calls.push({ kind: 'chat', args })} />
            </div>
          ) : (
            <div className="mx-auto flex max-w-[640px] flex-col gap-4 text-[14.5px]">
              <div className="user-message-bubble ml-auto max-w-[80%] rounded-2xl px-4 py-2.5">
                Monte um painel para decidir o que entra no próximo trimestre.
              </div>
              <p className="m-0">O painel está pronto.</p>
              <Chat />
            </div>
          )}
        </main>
      </CurrentUserContext.Provider>
    </ToastProvider>
  </QueryClientProvider>,
)
