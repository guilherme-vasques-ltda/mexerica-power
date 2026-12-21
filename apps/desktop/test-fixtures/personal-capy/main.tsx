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
const listeners = new Set<(epoch: number) => void>()
const visible = new Map([
  [first, new Set(['jam_fiction_1'])],
  [second, new Set(['jam_fiction_4'])],
])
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
      if (op.kind === 'capabilities') return { personalCapy: state === 'older' ? undefined : 1 }
      if (scope?.epoch !== epoch || scope.userId !== user) throw Error('Account changed')
      if (state === 'offline') throw Error('Offline')
      if (state === 'revoked') throw Error('agent_unauthorized')

      const selection = visible.get(user)!
      const revision = `revision-${epoch}`
      const items = (user === first ? names.slice(0, 3) : names.slice(3)).map((entry) => ({
        ...entry,
        selected: selection.has(entry.id),
      }))
      if (op.kind === 'capy-captains')
        return state === 'disconnected'
          ? { connected: false }
          : {
              revision,
              connected: true,
              items,
              chosen: items.filter((entry) => entry.selected),
              cursor: null,
            }
      if (op.kind === 'capy-select') {
        if (op.selected) selection.add(op.captain)
        else selection.delete(op.captain)
        return { ok: true }
      }
      if (op.kind === 'capy-history')
        return {
          captain: items.find((entry) => entry.id === op.captain),
          items: [
            {
              id: 'm1',
              source: 'user',
              author: 'Lia',
              text: 'Como está a revisão do catálogo de verão?',
            },
            {
              id: 'm2',
              source: 'assistant',
              author: '',
              text: 'A revisão das fotos já começou. A frente de descrições está esperando a lista final de produtos.',
            },
          ],
          cursor: null,
        }
      if (op.kind === 'capy-crew')
        return {
          items: [
            { id: 'jam_front_1', title: 'Revisar as fotos do catálogo', status: 'working' },
            { id: 'jam_front_2', title: 'Conferir as descrições da coleção', status: 'waiting' },
          ],
          more: false,
        }
      if (op.kind === 'capy-subagents')
        return {
          items: [
            { id: 'jam_agent_1', path: '1', title: 'Conferir fotos das frutas', status: 'done' },
            {
              id: 'jam_agent_2',
              path: '2',
              title: 'Revisar créditos das fotos',
              status: 'working',
            },
            {
              id: 'jam_agent_3',
              path: '2.1',
              title: 'Separar as fotos para revisão',
              status: 'waiting',
            },
          ],
          cursor: null,
        }
      throw Error('Unexpected fixture operation')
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

function Fixture() {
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
          <PersonalCapy teamId={team} page={page} />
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
