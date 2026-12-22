import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { BridgeOp } from '../../shared/mexerica/bot-bridge'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const team = 'a'.repeat(24)
const first = 'b'.repeat(24)
const second = 'c'.repeat(24)
let user = first
let epoch = 1
let state = params.get('state') ?? 'connected'
const sent = new Map<string, { id: string; source: 'user'; text: string; captain: string }>()
const listeners = new Set<(epoch: number) => void>()
const names = [
  {
    id: 'jam_fiction_1',
    name: 'Pomar Digital',
    description: 'Organiza o catálogo e acompanha a loja.',
    status: 'working',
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

        return { personalCapy: state === 'older' ? 2 : 3 }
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
      if (op.kind === 'capy-history') {
        const captain = items.find((entry) => entry.id === op.captain)

        if (!captain) throw new Error('No access')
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
            { id: 'm1', source: 'user', text: 'Como está a revisão do catálogo de verão?' },
            {
              id: 'm2',
              source: 'assistant',
              text: 'As fotos estão prontas. A equipe está revisando as descrições de 12 produtos e conferindo o estoque.',
            },
            ...[...sent.values()]
              .filter((item) => item.captain === op.captain)
              .flatMap((message) => [
                message,
                {
                  id: `reply-${message.id}`,
                  source: 'assistant',
                  text: 'As descrições ficam prontas hoje. Depois, vou reunir tudo em uma lista para você conferir.',
                },
              ]),
          ],
          cursor: null,
          beforeCursor: '0000000000002',
        }
      }
      if (op.kind === 'capy-send') {
        const previous = sent.get(op.clientKey)
        const id = previous?.id ?? String(sent.size + 1).padStart(13, '0')

        sent.set(op.clientKey, { id, text: op.text, source: 'user', captain: op.captain })
        if (state === 'uncertain' && !previous) throw new Error('Offline')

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
const { Button } = await import('../../src/components/ui/button')
const { queryClient } = await import('../../src/lib/query/client')

export function Fixture() {
  const [page, setPage] = useState<'bots' | 'tasks'>(
    params.get('page') === 'tasks' ? 'tasks' : 'bots',
  )
  const [identity, setIdentity] = useState(user)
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
      <main className="flex gap-3 bg-surface-canvas p-3 text-main" style={{ minHeight: '100vh' }}>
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
          <PersonalCapy teamId={team} active={page === 'bots'} />
          <PersonalCapy teamId={team} active={page === 'tasks'} tasks />
        </aside>
        <div className="flex-1 rounded-xl border border-line-control bg-surface-sheet p-6">
          <h1 className="text-lg font-semibold">Prévia com dados fictícios</h1>
          {params.has('qa') && (
            <div className="flex gap-2 pt-4">
              <Button onClick={switchUser}>Trocar conta fictícia</Button>
              <Button onClick={() => void setState('offline')}>Simular falha</Button>
              <Button onClick={() => void setState('connected')}>Restaurar conexão</Button>
              <Button onClick={() => void setState('revoked')}>Revogar acesso</Button>
            </div>
          )}
        </div>
      </main>
    </CurrentUserContext.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<Fixture />)
