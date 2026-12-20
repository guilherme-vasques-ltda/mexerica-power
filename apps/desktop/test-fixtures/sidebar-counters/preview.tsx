// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the sidebar waiting/failed counters and the Appearance switch, with made-up Bots:
// ?view=collapsed|open|many|empty|appearance, ?theme=light|dark and ?counters=off.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { ChatIcon } from '../../src/components/channels/channelParts'
import { ChatRowStatus } from '../../src/components/sidebar/ChatRowStatus'
import { SidebarSectionHeading } from '../../src/components/sidebar/SidebarSectionHeading'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { queryClient } from '../../src/lib/query/client'
import { BotSessionGroups, NewSessionButton } from '../../src/mexerica/home/BotSessionGroups'
import { AppearanceSection } from '../../src/views/settings/personalSections'

import type { Item, Section } from '../../src/components/sidebar/types'
import type { BotSection, BotSectionsEdit } from '../../src/mexerica/home/sections'

const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'collapsed'

const sessionSections = [
  {
    id: 'loja',
    name: 'Loja',
    collapsed: view === 'collapsed' || view === 'many' || view === 'empty',
    sessionIds: view === 'many' ? ['atendimento'] : ['ana', 'beto', 'caio', 'duda'],
  },
]

const sectionsResponse = (revision: number) => ({
  ok: true,
  value: { sections: sessionSections, revision, updatedAt: null },
})

Object.assign(window, {
  api: {
    appGetAppIcon: () => Promise.resolve('padrao'),
    appSetAppIcon: () => Promise.resolve(),
    appSetNativeTheme: () => Promise.resolve(),
    mexericaHome: (_team: string, op: { kind: string }) => {
      if (op.kind === 'capabilities')
        return Promise.resolve({ ok: true, value: { botSections: 1 } })

      return Promise.resolve(sectionsResponse(op.kind === 'sections' ? 1 : 2))
    },
  },
})

const AVATARS: Record<string, string> = {
  ana: '07-ada',
  beto: '05-rembrandt',
  caio: '09-frida',
  duda: '16-athena',
}

const avatarFor = (id: string) => AVATARS[id] ?? '05-rembrandt'

const botItem = (id: string, label: string, extra: Partial<Item> = {}): Item => {
  const faces = [{ id, name: label, agent: { avatar: avatarFor(id) } }]

  return {
    key: `agent-session:${id}`,
    label,
    enabled: true,
    bot: true,
    iconNode: <ChatIcon faces={faces} title={label} sidebar />,
    time: '09:42',
    preview: 'Tudo certo por aqui.',
    ...extra,
  }
}

const lojaItems: Item[] = [
  botItem('ana', 'Ana', {
    dot: 'waiting',
    time: '09:42',
    preview: 'Confirmar o frete para Manaus?',
  }),
  botItem('beto', 'Beto', {
    dot: 'waiting',
    time: '09:31',
    preview: 'Aprovar o pedido #4821?',
  }),
  botItem('caio', 'Caio', {
    failed: true,
    time: 'Ontem',
    preview: 'Não consegui gerar o relatório.',
    trailing: <ChatRowStatus runtimeState={{ state: 'idle', schemaVersion: 2, phase: 'failed' }} />,
  }),
  botItem('duda', 'Duda', {
    dot: 'waiting',
    time: '08:15',
    preview: 'Qual horário fica melhor para a entrega?',
  }),
]

const subTask = (root: string, n: number): Item => ({
  key: `agent-session:atendimento-${String(n)}`,
  label: `Conversa ${String(n)}`,
  enabled: true,
  task: true,
  botNested: true,
  botOrigin: 'Atendimento',
  parentKey: `agent-session:${root}`,
  dot: 'waiting',
  preview: 'Cliente aguardando resposta',
})

const idleItems: Item[] = [
  botItem('ana', 'Ana', { time: '09:42', preview: 'Tudo certo por aqui.' }),
  botItem('beto', 'Beto', { time: '09:31', preview: 'Pedido #4821 enviado.' }),
  botItem('caio', 'Caio', { time: 'Ontem', preview: 'Relatório pronto.' }),
  botItem('duda', 'Duda', { time: '08:15', preview: 'Entrega confirmada.' }),
]

const manyItems: Item[] = [
  botItem('atendimento', 'Atendimento', {
    time: 'Agora',
    preview: '12 conversas esperando resposta',
  }),
  ...Array.from({ length: 12 }, (_, index) => subTask('atendimento', index + 1)),
]

const looseItems: Item[] = [
  botItem('bento', 'Bento', { time: 'Ontem', preview: 'Resumo enviado.' }),
]

const noop = () => false

const listProps = {
  scope: { kind: 'team', teamId: 'demo' },
  active: 'team.agent',
  teamView: true,
  newChatActive: false,
  archivingIds: new Set<string>(),
  isGroupCollapsed: (section: Pick<Section, 'title' | 'defaultCollapsed'>) =>
    section.title === 'agent-session:atendimento',
  toggleGroup: noop,
  favoriteMatch: noop,
  canFavorite: () => false,
  toggleFavorite: noop,
  onItemMenu: noop,
  onSelect: noop,
}

const lojaSection = (collapsed: boolean): BotSection => ({
  id: 'loja',
  name: 'Loja',
  collapsed,
  sessionIds: ['ana', 'beto', 'caio', 'duda'],
})

function SidebarPanel() {
  const items =
    view === 'collapsed' || view === 'open'
      ? [...lojaItems, ...looseItems]
      : view === 'empty'
        ? [...idleItems, ...looseItems]
        : [...manyItems, ...looseItems]
  const sections: BotSection[] =
    view === 'many'
      ? [{ id: 'loja', name: 'Suporte', collapsed: false, sessionIds: ['atendimento'] }]
      : [lojaSection(view === 'collapsed' || view === 'empty')]

  return (
    <div className="min-h-screen bg-appBg p-4 text-main">
      <aside className="flex min-h-[560px] w-[300px] flex-col rounded-xl border border-line-control/60 bg-surface-panel p-2.5">
        <div className="flex items-center px-2.5 pb-1">
          <SidebarSectionHeading
            section={{ title: 'Channels', items: [] }}
            collapsed={false}
            toggle={noop}
          />
          <NewSessionButton teamId="demo" count={sections.length} />
        </div>
        <BotSessionGroups
          teamId="demo"
          sections={[{ items }]}
          listProps={listProps as never}
          sessions={{
            sections,
            edit: (_change: BotSectionsEdit) => Promise.resolve(),
          }}
        />
      </aside>
    </div>
  )
}

function AppearancePanel() {
  return (
    <div className="min-h-screen bg-appBg p-8 text-main">
      <main className="mx-auto max-w-[640px] rounded-xl bg-surface-sheet p-8">
        <AppearanceSection />
      </main>
    </div>
  )
}

export function Preview() {
  return (
    <ThemeProvider isolated>
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext.Provider
          value={{ id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }}
        >
          {view === 'appearance' ? <AppearancePanel /> : <SidebarPanel />}
        </CurrentUserContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

const root = document.getElementById('root')

if (root) createRoot(root).render(<Preview />)
