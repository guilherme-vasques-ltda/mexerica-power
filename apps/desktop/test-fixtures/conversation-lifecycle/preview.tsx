// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of Done for now, Snooze and Archive with made-up Bots:
// ?view=sidebar|menu|archive|task|appearance, ?state=auto|never, ?filter=settled,
// ?theme=light|dark and ?style=classic.
import { QueryClientProvider } from '@tanstack/react-query'
import { Archive } from 'lucide-react'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import { ContextMenu } from '../../src/components/ContextMenu'
import { SidebarSectionHeading } from '../../src/components/sidebar/SidebarSectionHeading'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { t } from '../../src/i18n'
import { queryClient } from '../../src/lib/query/client'
import { ArchiveLifecycleDialog } from '../../src/mexerica/conversation-lifecycle/ArchiveLifecycleDialog'
import { LifecycleFilterSwitch } from '../../src/mexerica/conversation-lifecycle/LifecycleFilterSwitch'
import { lifecycleMenuItems } from '../../src/mexerica/conversation-lifecycle/sidebarLifecycleItems'
import { TaskLifecycleButtons } from '../../src/mexerica/conversation-lifecycle/TaskLifecycleActions'
import { WokeBadge } from '../../src/mexerica/conversation-lifecycle/WokeBadge'
import { BotSessionGroups, NewSessionButton } from '../../src/mexerica/home/BotSessionGroups'
import { ConversationLifecyclePreference } from '../../src/mexerica/settings/ConversationLifecyclePreference'
import { ContentMinimapPreference } from '../../src/mexerica/settings/ContentMinimapPreference'
import { AppearanceSection } from '../../src/views/settings/personalSections'

import type { Item } from '../../src/components/sidebar/types'
import type { ConversationLifecycleFilter } from '../../src/mexerica/conversation-lifecycle/contract'

const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'sidebar'
const ACTIVE = { settledAt: null, snoozedUntil: null, wokeReason: null }
const MERGED = '2026-12-19T15:10:00.000Z'
const STATES = {
  auto: {
    ...ACTIVE,
    settledAt: MERGED,
    automaticCompletion: { completedAt: MERGED, never: false },
  },
  never: { ...ACTIVE, automaticCompletion: { completedAt: null, never: true } },
}
const shown = STATES[params.get('state') as keyof typeof STATES] ?? ACTIVE
let preference = { supported: true, enabled: true }

Object.assign(window, {
  api: {
    appGetAppIcon: () => Promise.resolve('padrao'),
    appSetAppIcon: () => Promise.resolve(),
    appSetNativeTheme: () => Promise.resolve(),
    mexericaHome: (_team: string, op: { kind: string }) =>
      Promise.resolve(
        op.kind === 'capabilities'
          ? { ok: true, value: { botSections: 1 } }
          : { ok: true, value: { sections: [], revision: 1, updatedAt: null } },
      ),
    agentSetConversationLifecycle: () => Promise.resolve({ lifecycle: ACTIVE }),
    agentGetConversationLifecycle: () =>
      Promise.resolve({ lifecycle: shown, activeAutomations: { loops: 1, triggers: 1 } }),
    mexericaTaskCompletion: (request: { type: string; enabled?: boolean }) => {
      if (request.type === 'set')
        preference = { supported: true, enabled: Boolean(request.enabled) }

      return Promise.resolve(
        request.type === 'task' ? { ...preference, result: { lifecycle: ACTIVE } } : preference,
      )
    },
  },
})

const bot = (id: string, label: string, extra: Partial<Item> = {}): Item => ({
  key: `agent-session:${id}`,
  label,
  enabled: true,
  task: true,
  time: '09:42',
  preview: 'Tudo certo por aqui.',
  ...extra,
})

const ROWS: Record<ConversationLifecycleFilter, Item[]> = {
  active: [
    bot('ana', 'Ana · Loja online', {
      time: '09:42',
      preview: 'Posso publicar a nova vitrine?',
      dot: 'waiting',
      note: <WokeBadge reason="approval" />,
    }),
    bot('beto', 'Beto · Financeiro', { time: '09:31', preview: 'Conciliação de dezembro pronta.' }),
    bot('caio', 'Caio · Site', {
      time: '08:50',
      preview: 'Qual cor fica no botão?',
      note: <WokeBadge reason="question" />,
    }),
  ],
  snoozed: [
    bot('duda', 'Duda · Campanha de Natal', { time: 'Seg 09:00', preview: 'Volta na segunda.' }),
  ],
  settled: [
    bot('fabi', 'Fabi · Checkout novo', {
      time: 'Ontem',
      preview: 'O PR do checkout foi mesclado.',
      lifecycle: STATES.auto,
    }),
    bot('eva', 'Eva · Relatório semanal', { time: 'Ontem', preview: 'Relatório enviado.' }),
  ],
}

const noop = () => false

const listProps = {
  scope: { kind: 'team', teamId: 'demo' },
  active: 'team.agent',
  teamView: true,
  newChatActive: false,
  archivingIds: new Set<string>(),
  isGroupCollapsed: () => false,
  toggleGroup: noop,
  favoriteMatch: noop,
  canFavorite: () => false,
  toggleFavorite: noop,
  onItemMenu: noop,
  onSelect: noop,
}

function SidebarPanel({ menu }: { menu: boolean }) {
  const [filter, setFilter] = useState<ConversationLifecycleFilter>(
    params.get('filter') === 'settled' ? 'settled' : 'active',
  )
  const items = [
    ...lifecycleMenuItems({
      lifecycle: shown,
      sessionId: 'fabi',
      onState: () => {},
      taskCompletion: { enabled: true },
      onTaskCompletion: () => {},
    }),
    { key: 'sep', separator: true as const },
    { key: 'archive', label: t('Archive'), icon: Archive, onSelect: () => {} },
  ]

  return (
    <div className="min-h-screen bg-appBg p-4 text-main">
      <aside className="flex min-h-[560px] w-[300px] flex-col rounded-xl border border-line-control/60 bg-surface-panel p-2.5">
        <div className="flex items-center px-2.5 pb-1">
          <SidebarSectionHeading
            section={{ title: 'Channels', items: [] }}
            collapsed={false}
            toggle={noop}
          />
          <NewSessionButton teamId="demo" count={0} />
        </div>
        <div className="flex shrink-0 px-2.5 pb-1.5">
          <LifecycleFilterSwitch compact value={filter} onChange={setFilter} />
        </div>
        <BotSessionGroups
          teamId="demo"
          sections={[{ items: ROWS[filter] }]}
          listProps={listProps as never}
          sessions={{ sections: [], edit: () => Promise.resolve() }}
        />
      </aside>
      {menu && <ContextMenu x={250} y={150} items={items} onClose={() => {}} />}
    </div>
  )
}

function TaskPanel() {
  return (
    <div className="min-h-screen bg-appBg p-8 text-main">
      <main className="mx-auto max-w-[560px] space-y-4 rounded-xl bg-surface-sheet p-6">
        <div>
          <p className="text-[12px] text-tertiary">Projeto · Loja online</p>
          <h1 className="text-[17px] font-semibold">Trocar o checkout da loja</h1>
          <p className="mt-1 text-[13px] text-secondary">
            Fabi abriu o PR com o checkout novo e os testes de pagamento.
          </p>
        </div>
        <TaskLifecycleButtons teamId="demo" sessionId="ana" lifecycle={shown} canArchive />
      </main>
    </div>
  )
}

function AppearancePanel() {
  return (
    <div className="min-h-screen bg-appBg p-8 text-main">
      <main className="mx-auto max-w-[640px] rounded-xl bg-surface-sheet p-8">
        <AppearanceSection />
        <ContentMinimapPreference />
        <ConversationLifecyclePreference />
      </main>
    </div>
  )
}

function Body() {
  if (view === 'archive')
    return (
      <>
        <SidebarPanel menu={false} />
        <ArchiveLifecycleDialog
          count={2}
          workInProgress={false}
          onOpenWork={() => {}}
          onClose={() => {}}
          onArchive={() => {}}
          onDoneForNow={() => {}}
        />
      </>
    )
  if (view === 'task') return <TaskPanel />
  if (view === 'appearance') return <AppearancePanel />

  return <SidebarPanel menu={view === 'menu'} />
}

export function Preview() {
  return (
    <ThemeProvider isolated>
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext.Provider
          value={{ id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }}
        >
          <Body />
        </CurrentUserContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

const root = document.getElementById('root')

if (root) createRoot(root).render(<Preview />)
