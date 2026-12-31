import { PanelRight } from 'lucide-react'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import { failureText } from './failures'
import { isLinkOp, linkAnswer, projectsBridge } from './links'

import type { BridgeOp } from '../../shared/mexerica/bot-bridge'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const team = 'a'.repeat(24)
const first = 'b'.repeat(24)
const second = 'c'.repeat(24)
let user = first
let epoch = 1
let state = params.get('state') ?? 'connected'
// `?fail=<reason>`: the conversation is read once, then every read of it fails that way.
const fail = params.get('fail')
let reads = 0
// `?delivery=received|unknown|conversation`: how far a sent message is shown to have got.
const delivery = params.get('delivery')
const hidden = delivery === 'received' || delivery === 'unknown'
const sent = new Map<
  string,
  { id: string; source: 'user'; text: string; captain: string; clientKey: string }
>()
const listeners = new Set<(epoch: number) => void>()
const names = [
  {
    id: 'jam_fiction_1',
    name: 'Pomar Digital',
    description: 'Organiza o catálogo e acompanha a loja.',
    status: 'working',
    face: { emoji: '🍊', background: '#f6d7b0' },
  },
  {
    id: 'jam_fiction_2',
    name: 'Caderno da Horta',
    description: 'Cuida dos guias da cooperativa.',
    status: 'idle',
  },
  {
    id: 'jam_fiction_3',
    name: 'Feira de Sábado',
    description: 'Coordena os preparativos semanais.',
    status: 'waiting',
  },
  {
    id: 'jam_fiction_4',
    name: 'Oficina Azul',
    description: 'Planeja o acervo de moldes.',
    status: 'idle',
  },
] as const

Object.assign(window, {
  api: {
    apiUrlSync: () => '',
    appOpenExternal: async (url: string) => {
      document.documentElement.dataset.opened = url
    },
    mexericaProjects: projectsBridge,
    mexericaSharedTaskEpoch: async () => epoch,
    onMexericaSharedTaskScope: (listener: (value: number) => void) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    mexericaBotBridge: async (
      _team: string,
      op: BridgeOp,
      scope?: { epoch: number; userId: string },
    ) => {
      if (op.kind === 'capabilities') {
        if (state === 'server-offline') throw new Error('Offline')

        return { personalCapy: state === 'older' ? 2 : 3, capyProjects: 1 }
      }
      if (scope?.epoch !== epoch || scope.userId !== user) throw new Error('Account changed')
      if (op.kind === 'agent-connect' || op.kind === 'agent-disconnect') {
        state = op.kind === 'agent-connect' ? 'connected' : 'disconnected'

        return {}
      }
      if (state === 'offline') throw new Error('Offline')
      if (state === 'revoked')
        throw new Error('__ATLAS_API_ERROR__{"message":"No access","code":"agent_unauthorized"}')

      const revision = `0${epoch}`.repeat(32)

      if (
        op.kind.startsWith('capy-') &&
        'revision' in op &&
        op.revision &&
        op.revision !== revision
      )
        throw new Error('__ATLAS_API_ERROR__{"message":"No access","code":"agent_unauthorized"}')
      const items = (user === first ? names.slice(0, 3) : names.slice(3)).map((entry) => ({
        ...entry,
        projectId: 'fictional-project',
      }))

      if (op.kind === 'capy-captains')
        return state === 'disconnected'
          ? { connected: false }
          : {
              revision,
              connected: true,
              items,
              chosen: items.filter((entry) => op.pinned?.includes(entry.id)),
              cursor: null,
            }
      if (isLinkOp(op)) return linkAnswer(op, revision, items)
      if (op.kind === 'capy-history') {
        const captain = items.find((entry) => entry.id === op.captain)

        if (!captain) throw new Error('No access')
        if (fail && reads++ > 0) throw new Error(failureText(fail))
        if (op.before)
          return {
            captain,
            items: [{ id: 'm0', source: 'assistant', text: 'Recebi o catálogo anterior.' }],
            cursor: '0000000000001',
            beforeCursor: null,
          }

        return {
          captain,
          items: [
            {
              id: 'm1',
              source: 'user',
              text: 'Como está a revisão do catálogo de verão?\nPreciso fechar hoje.',
            },
            {
              id: 'm2',
              source: 'assistant',
              text: 'As fotos estão **prontas**. A equipe está:\n\n- revisando as descrições de 12 produtos;\n- conferindo o estoque.',
            },
            {
              id: 'm3',
              source: 'assistant',
              text: 'O caminho até a publicação:\n\n```mermaid\ngraph TD\n  Fotos --> Descrições --> Estoque\n```\n\n![Gráfico](https://images.example.com/grafico.png)',
            },
            ...[...sent.values()]
              .filter((item) => !hidden && item.captain === op.captain)
              .flatMap((message) => [
                message,
                ...(delivery === 'conversation'
                  ? []
                  : [
                      {
                        id: `reply-${message.id}`,
                        source: 'assistant',
                        text: 'As descrições ficam prontas hoje. Depois, vou reunir tudo em uma lista para você conferir.',
                      },
                    ]),
              ]),
          ],
          cursor: null,
          beforeCursor: '0000000000002',
        }
      }
      if (op.kind === 'capy-send') {
        const previous = sent.get(op.clientKey)
        const id = previous?.id ?? String(sent.size + 1).padStart(13, '0')

        const { text, captain, clientKey } = op

        sent.set(clientKey, { id, text, source: 'user', captain, clientKey })
        if ((state === 'uncertain' || delivery === 'unknown') && !previous)
          throw new Error('Offline')

        return { id, deduped: Boolean(previous) }
      }
      if (op.kind === 'capy-crew')
        return {
          items: [
            { id: 'front1', title: 'Catálogo de verão', status: 'working' },
            { id: 'front2', title: 'Separação de pedidos', status: 'waiting' },
          ],
          more: false,
        }
      if (op.kind === 'capy-subagents')
        return {
          items:
            op.thread === 'front1'
              ? [
                  { id: 'sub1', path: '1', title: 'Revisar descrições', status: 'working' },
                  { id: 'sub2', path: '2', title: 'Conferir fotos', status: 'done' },
                ]
              : [],
          cursor: null,
        }
      throw new Error('Unexpected fixture operation')
    },
  },
})

localStorage.setItem('nuphos.locale', 'pt-BR')
document.documentElement.classList.add(theme)
await import('../../src/index.css')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { PersonalCapy } = await import('../../src/mexerica/bot-bridge/PersonalCapy')
const { CapyCaptainPage } = await import('../../src/mexerica/bot-bridge/CapyCaptainPage')
const { Button } = await import('../../src/components/ui/button')
const { queryClient } = await import('../../src/lib/query/client')
const { TasksTree } = await import('./tasks-tree')

export function Fixture() {
  const [page, setPage] = useState<'bots' | 'tasks'>(
    params.get('page') === 'tasks' ? 'tasks' : 'bots',
  )
  const [identity, setIdentity] = useState(user)
  const [opened, setOpened] = useState(false)
  const switchUser = () => {
    user = user === first ? second : first
    epoch += 1
    setIdentity(user)
    listeners.forEach((notify) => notify(epoch))
  }
  const setState = (value: string) => {
    state = value

    return queryClient.invalidateQueries()
  }

  return (
    <CurrentUserContext.Provider value={{ id: identity } as never}>
      <main className="flex gap-2 bg-surface-canvas p-2 text-main" style={{ height: '100vh' }}>
        <aside className="w-72 shrink-0 rounded-xl border border-line-control bg-surface-sheet px-2 py-3">
          <div className="flex gap-1 px-2">
            <Button
              size="sm"
              variant={page === 'bots' ? 'secondary' : 'ghost'}
              onClick={() => setPage('bots')}
            >
              Bots
            </Button>
            <Button
              size="sm"
              variant={page === 'tasks' ? 'secondary' : 'ghost'}
              onClick={() => setPage('tasks')}
            >
              Tarefas
            </Button>
          </div>
          {page === 'bots' && <div className="px-4 pt-4 text-[13px] font-medium">Berga</div>}
          <PersonalCapy
            teamId={team}
            active={page === 'bots'}
            current={opened}
            onOpen={() => setOpened(true)}
          />
          <PersonalCapy teamId={team} active={page === 'tasks'} tasks />
          {page === 'tasks' && <TasksTree key={identity} teamId={team} />}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col rounded-xl border border-line-control bg-surface-sheet">
          {opened ? (
            <CapyCaptainPage key={identity} teamId={team} />
          ) : (
            <h1 className="p-6 text-lg font-semibold">Prévia com dados fictícios</h1>
          )}
          {params.has('qa') && (
            <div className="flex flex-wrap gap-2 p-3">
              <Button onClick={switchUser}>Trocar conta fictícia</Button>
              <Button onClick={() => void setState('offline')}>Simular falha</Button>
              <Button onClick={() => void setState('connected')}>Restaurar conexão</Button>
              <Button onClick={() => void setState('revoked')}>Revogar acesso</Button>
            </div>
          )}
        </div>
        {/* The app's floating panel button, at its real position: headers must stay clear of it. */}
        <button
          type="button"
          aria-label="Painel fictício"
          className="workspace-dock-toggle flex h-7 w-7 items-center justify-center rounded-md border border-line-control"
        >
          <PanelRight className="h-4 w-4" />
        </button>
      </main>
    </CurrentUserContext.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<Fixture />)
