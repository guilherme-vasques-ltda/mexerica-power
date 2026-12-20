// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fictional preview of citing a project's deliverable with "@" (MEP-1308): no account, no
// service, nothing is sent.
import { QueryClientProvider } from '@tanstack/react-query'
import { useRef } from 'react'
import { createRoot } from 'react-dom/client'

import type { DeliverablesOperation } from '../../src/mexerica/projects-area/deliverables/contract'
import type { ProjectOperation } from '../../src/mexerica/projects/contract'

import { PLAN_ID, PROJECT_ID, TASK_GUIDE, TEAM, conversations, items } from './entregaveis-data'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const screen = params.get('screen') ?? 'picker'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const notFound = {
  ok: false,
  status: 404,
  message: `__ATLAS_API_ERROR__${JSON.stringify({ message: 'Not found', code: 'project_not_found' })}`,
}

const api = {
  mexericaProjects: async (_teamId: string, raw: ProjectOperation) => {
    if (raw.kind === 'capabilities')
      return { ok: true, value: { projects: 1, deliverables: 1, deliverableMentions: 1 } }
    const op = raw as DeliverablesOperation

    if (op.kind === 'deliverables')
      return { ok: true, value: { items: items.map(({ content: _c, ...summary }) => summary) } }
    if (op.kind === 'deliverable') {
      const found = items.find((entry) => entry.id === op.deliverableId)

      return found && screen !== 'denied' ? { ok: true, value: { item: found } } : notFound
    }

    return { ok: true, value: {} }
  },
  agentListConversations: async () => ({ conversations, nextCursor: null }),
  agentGetConversationParticipants: async () => ({ participants: [{ id: 'demo' }] }),
  atlasListRuntimeInstances: async () => [],
  atlasListTeamMembers: async () => [
    { id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' },
    { id: 'bia', name: 'Bia', username: 'bia', email: 'bia@example.invalid' },
  ],
}

Object.assign(window, { api })
const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { useComposerMentions } = await import('../../src/components/agent/panel/useComposerMentions')
const { AtlasMentionInline } = await import('../../src/components/agent/panel/messageInline')
const { deliverableMentionUrl } =
  await import('../../src/mexerica/projects-area/deliverables/mention')

await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

export function Composer() {
  const editorRef = useRef<HTMLDivElement>(null)
  const mentions = useComposerMentions(editorRef, () => undefined, {
    teamId: TEAM,
    sessionId: TASK_GUIDE,
  })

  return (
    <div className="rounded-2xl border border-main bg-main p-3 shadow-sm">
      <div
        ref={editorRef}
        role="textbox"
        aria-label="Mensagem"
        contentEditable
        suppressContentEditableWarning
        className="min-h-[56px] whitespace-pre-wrap text-[14px] text-main outline-none"
        onInput={mentions.onInput}
        onKeyDown={(event) => mentions.onKeyDown(event)}
      />
      {mentions.ui}
    </div>
  )
}

export function SentMessage() {
  return (
    <div className="flex justify-end">
      <div className="user-message-bubble max-w-[520px] rounded-2xl bg-state-selected px-4 py-2.5 text-[14px] text-main">
        Siga o <AtlasMentionInline url={deliverableMentionUrl(TEAM, PROJECT_ID, PLAN_ID)} /> e abra
        o PR quando terminar.
      </div>
    </div>
  )
}

export function Demo() {
  return (
    <div className="flex min-h-screen bg-appBg text-main">
      <main
        style={{ height: 'calc(100vh - 1rem)' }}
        className="m-2 flex flex-1 flex-col justify-end gap-6 overflow-hidden rounded-2xl border border-main bg-main p-8"
      >
        {screen === 'sent' || screen === 'denied' ? <SentMessage /> : null}
        <div className="mx-auto w-full max-w-[720px]">
          <Composer />
        </div>
      </main>
    </div>
  )
}

createRoot(document.getElementById('root') ?? document.body).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider
      value={{ id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }}
    >
      <Demo />
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
