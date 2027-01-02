// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of Berga's background wakes on made-up messages, drawn by the real chat list:
// ?theme=light|dark, ?locale=ur, ?screen=new, ?level=zen, ?off=1 and ?view=appearance.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { ConversationMessageList } from '../../src/components/agent/panel/conversationMessageList'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { queryClient } from '../../src/lib/query/client'
import { BergaScreenContext } from '../../src/mexerica/berga/screen/context'
import { QuietWakesPreference } from '../../src/mexerica/settings/QuietWakesPreference'

import type { Message, Tab } from '../../src/components/agent/panel/model'
import type { Part } from '../../src/components/agent/panel/parts'

const params = new URLSearchParams(location.search)

Object.assign(window, { api: { agentNotifyStopped: () => Promise.resolve() } })

const at = Date.UTC(2027, 0, 2, 12, 4)
const wake = (id: string, title: string, bergaWake: 'quiet' | 'tell'): Message => ({
  id,
  role: 'user',
  createdAt: at,
  parts: [{ type: 'text', text: `A step of a delegated Berga request changed: ${title}` }],
  metadata: {
    version: 1,
    sender: { type: 'system', id: 'berga', displayName: 'Berga' },
    source: 'agent.resource',
    sentAt: new Date(at).toISOString(),
    bergaWake,
  },
})
const reply = (id: string, ...parts: Part[]): Message => ({
  id,
  role: 'assistant',
  createdAt: at,
  parts,
})
const silent = (id: string): Message =>
  reply(
    id,
    {
      type: 'tool',
      toolCallId: `read-${id}`,
      toolName: 'Read',
      input: { file_path: 'notes.md' },
      output: 'ok',
      state: 'output-available',
    },
    { type: 'reasoning', text: 'Nada mudou.' },
    {
      type: 'memory-provenance',
      id: `memory-${id}`,
      sessionId: 's1',
      personalIds: ['one'],
      teamIds: [],
      fetchedIds: [],
      fetchedCount: 0,
      createdAt: new Date(at).toISOString(),
    },
    { type: 'text', text: '(no response)' },
    {
      type: 'data-mexerica-proof',
      data: {
        read: { files: 1, pages: 0, searches: 0 },
        done: { files: 0, messages: 0, commands: 0, other: 0 },
        asked: 0,
        failed: 0,
        unconfirmed: 0,
        refused: 0,
        items: [{ state: 'read', kind: 'file', name: 'notes.md' }],
      },
    },
  )

const messages: Message[] = [
  {
    id: 'u',
    role: 'user',
    createdAt: at,
    parts: [{ type: 'text', text: 'Confira o contrato, o pagamento e a reunião.' }],
  },
  reply('a', { type: 'text', text: 'Pedi para três Agentes. Aviso quando terminarem.' }),
  wake('w1', 'contrato', 'quiet'),
  silent('a1'),
  wake('w2', 'pagamento', 'quiet'),
  silent('a2'),
  wake('w3', 'reunião', 'quiet'),
  silent('a3'),
  wake('w4', 'resultado', 'tell'),
  reply('a4', {
    type: 'text',
    text: 'Tudo certo: contrato assinado, pagamento feito e reunião marcada para **terça, 10h**.',
  }),
  wake('w5', 'reunião', 'quiet'),
  reply('a5', {
    type: 'tool',
    toolCallId: 'question',
    toolName: 'request_user_decision',
    input: { question: 'A sala mudou. Aviso os convidados?', options: ['Avisar', 'Agora não'] },
    state: 'input-available',
  }),
]

const tab = {
  id: 't1',
  sessionId: 's1',
  title: 'Berga',
  berga: true,
  messages,
  streaming: false,
  error: null,
  credentialAccess: {},
} as unknown as Tab

const noop = () => {}

function Chat() {
  return (
    <div className="min-h-screen bg-appBg text-main">
      <main className="mx-auto max-w-[700px] px-4 py-6">
        <BergaScreenContext.Provider value={params.get('screen') === 'new'}>
          <ConversationMessageList
            visible
            tab={tab}
            lastMsg={messages.at(-1)}
            now={at}
            statusLabel={null}
            hasEarlier={false}
            captureEarlierAnchor={noop}
            isTeamAdmin={false}
            onRequestFeedbackComment={noop}
            onWaitingCardDrawn={() => undefined}
          />
        </BergaScreenContext.Provider>
      </main>
    </div>
  )
}

function Appearance() {
  return (
    <div className="min-h-screen bg-appBg p-8 text-main">
      <main className="mx-auto max-w-[640px] rounded-xl bg-surface-sheet px-8 pb-8">
        <QuietWakesPreference />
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
          {params.get('view') === 'appearance' ? <Appearance /> : <Chat />}
        </CurrentUserContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

const root = document.getElementById('root')

if (root) createRoot(root).render(<Preview />)
