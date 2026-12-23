// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of ⌘K in pt-BR with made-up conversations: ?theme=light|dark and ?berga=no-computer|slow.
// Type "férias" for results, "xyz" for none; ?sources=off has one source not answering.
// "multa" is only inside a PDF and a .zip: found once the option to search inside files is on.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { SessionSearchDialog } from '../../src/components/session-search/SessionSearchDialog'
import { ToastProvider } from '../../src/components/ui/ToastProvider'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { queryClient } from '../../src/lib/query/client'

const params = new URLSearchParams(location.search)
const berga = params.get('berga')
const wikiOff = params.get('sources') === 'off'
const at = '2026-12-21T12:00:00Z'
const conversation = (sessionId: string, title: string, firstMessage: string) => ({
  sessionId,
  title,
  firstMessage,
  messageCount: 4,
  createdAt: at,
  lastActiveAt: at,
  teamId: 'demo',
  userId: 'demo',
})
const conversations = [
  conversation('ferias', 'Escala de férias de janeiro', 'Monte a escala de férias do time'),
  conversation('politica', 'Política de férias', 'Resuma a política de férias em uma página'),
]

const excerpt = 'Em caso de rescisão, a multa será de 10% do valor restante do contrato.'
const insidePdf = {
  sessionId: 'contrato',
  conversationTitle: 'Contrato do aluguel da loja',
  conversationKind: 'agent',
  isBot: false,
  messageId: 'c1',
  messageIndex: 0,
  role: 'user',
  senderName: 'Ana',
  createdAt: at,
  matchSource: 'attachment',
  attachment: { fileName: 'Contrato de aluguel.pdf', groupId: 'g1', fileId: 'f1', page: 4 },
  snippet: excerpt,
  matchRanges: [{ start: excerpt.indexOf('multa'), end: excerpt.indexOf('multa') + 5 }],
}

const zipExcerpt = 'Resumo: multa de 10% e aviso de 60 dias.'
const insideZip = {
  ...insidePdf,
  sessionId: 'documentos',
  conversationTitle: 'Documentos da loja',
  messageId: 'c2',
  attachment: {
    fileName: 'documentos.zip',
    groupId: 'g2',
    fileId: 'f2',
    inside: 'contratos/resumo.txt',
  },
  snippet: zipExcerpt,
  matchRanges: [{ start: zipExcerpt.indexOf('multa'), end: zipExcerpt.indexOf('multa') + 5 }],
}

/** A small contract with its fine on page 4. */
function contractPdf() {
  const lines = ['Contrato de aluguel', 'Prazo e valor', 'Conservacao da loja', `4. ${excerpt}`]
  const pages = lines.map((line, at) => {
    const text = `BT /F1 14 Tf 60 740 Td (${line}) Tj ET`

    return `${String(at * 2 + 4)} 0 obj <</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents ${String(at * 2 + 5)} 0 R>> endobj
${String(at * 2 + 5)} 0 obj <</Length ${String(text.length)}>> stream
${text}
endstream endobj`
  })
  const kids = lines.map((_, at) => `${String(at * 2 + 4)} 0 R`).join(' ')
  const source = `%PDF-1.4
1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj
2 0 obj <</Type/Pages/Count 4/Kids[${kids}]>> endobj
3 0 obj <</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>> endobj
${pages.join('\n')}
trailer <</Root 1 0 R/Size 12>>
%%EOF`

  return Uint8Array.from(source, (char) => char.charCodeAt(0))
}

async function askBerga(op: { kind: string }) {
  if (op.kind === 'capabilities') return { ok: true, value: { berga: 1 } }
  if (berga === 'no-computer') return { ok: false, status: 409, message: 'no computer' }
  if (berga === 'slow') await new Promise((resolve) => setTimeout(resolve, 600_000))

  return { ok: true, value: { sessionId: 'berga' } }
}

const ok = (value: unknown) => Promise.resolve({ ok: true, value })
const page = (id: string, title: string, folder: string) => ({ id, title, folder, updatedAt: at })
const hits = (query: string, items: unknown[]) => (query.startsWith('f') ? items : [])

function drive(op: { kind: string; wiki?: boolean; query?: string }) {
  if (op.kind === 'capabilities') return ok({ botStorageDocuments: true })
  if (op.wiki && wikiOff) return Promise.resolve({ ok: false, status: 503, message: 'offline' })
  const items = hits(
    op.query ?? '',
    op.wiki
      ? [page('w1', 'Como pedir férias', 'Pessoas')]
      : [
          page('d1', 'Férias 2027: calendário do time', 'Pessoas'),
          page('d2', 'Modelo de aviso de férias', 'Modelos'),
        ],
  )

  return ok({ total: items.length, unread: op.wiki ? 4 : 0, items })
}

const known: Record<string, unknown> = {
  apiUrlSync: () => 'https://example.invalid',
  mexericaDrive: (_team: string, op: { kind: string }) => drive(op),
  mexericaSearchMemories: (_team: string, query: string) =>
    ok({
      items: hits(query, [
        {
          id: 'm1',
          scope: 'team',
          title: '',
          snippet: 'As férias precisam ser pedidas com 30 dias de antecedência',
          updatedAt: at,
        },
      ]),
      hasMore: false,
    }),
  mexericaProjects: (_team: string, op: { query?: string }) =>
    ok({
      hits: hits(op.query ?? '', [
        {
          projectId: 'p1',
          project: 'Site da loja',
          path: 'conteudo/avisos.md',
          line: 12,
          text: 'Entregas nas férias coletivas de janeiro',
        },
      ]),
      more: false,
      partial: false,
      away: ['App de entregas'],
    }),
  mexericaPersonalNotes: (_scope: unknown, op: { kind: string; query?: string }) =>
    ok(
      op.kind === 'capability'
        ? { personalNotes: true, version: 1 }
        : {
            notes: hits(op.query ?? '', [
              {
                id: 'n1',
                title: 'Ideias para as férias',
                preview: 'Praia ou serra?',
                updatedAt: at,
              },
            ]),
          },
    ),
  teamSkillsGetManifest: (_team: string, scope: string) =>
    Promise.resolve({
      skills:
        scope === 'team'
          ? [{ name: 'escala-de-ferias', description: 'Monta a escala de férias do time' }]
          : [],
    }),
  mexericaBerga: (_team: string, op: { kind: string }) => askBerga(op),
  mexericaSearchMessages: (_team: string, op: { q: string; inFiles?: boolean }) =>
    ok({
      hits: op.inFiles && op.q.startsWith('multa') ? [insidePdf, insideZip] : [],
      nextCursor: null,
      hasMore: false,
      indexingPending: false,
      files: { unread: op.inFiles ? ['Recibo escaneado.pdf'] : [] },
    }),
  mexericaReadFoundFile: () => Promise.resolve(contractPdf()),
  agentListConversations: (_team: string, options?: { search?: string }) =>
    Promise.resolve({
      conversations: options?.search?.startsWith('f') ? conversations : [],
      hasMore: false,
      nextCursor: null,
    }),
}

Object.assign(window, {
  api: new Proxy(known, {
    get: (target, name: string) =>
      target[name] ?? (name.startsWith('on') ? () => () => undefined : () => Promise.resolve([])),
  }),
})

const noop = () => undefined

export function Preview() {
  return (
    <ThemeProvider isolated>
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext.Provider
          value={{ id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }}
        >
          <ToastProvider>
            <div className="min-h-screen bg-appBg text-main" />
            <SessionSearchDialog
              teamId="demo"
              teamName="Loja da Ana"
              userId="demo"
              open
              onClose={noop}
              onExited={noop}
              onOpen={noop}
              onCommand={noop}
              onAskBerga={noop}
              onConnectComputer={noop}
            />
          </ToastProvider>
        </CurrentUserContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

const root = document.getElementById('root')

if (root) createRoot(root).render(<Preview />)
