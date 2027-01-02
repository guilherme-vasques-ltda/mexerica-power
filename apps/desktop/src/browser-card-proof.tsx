import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import './index.css'
import './mexerica/theme/rtl.css'

import { BrowserReply } from './mexerica/browser-live/BrowserReply'
import { browserReplyActivity } from './mexerica/browser-live/replyActivity'

import type { BrowserLiveRequest, BrowserLiveTab } from '../shared/mexerica/browser-profiles'
import type { Message } from './components/agent/panel/model'

const canvas = document.createElement('canvas')

canvas.width = 560
canvas.height = 350
const picture = canvas.getContext('2d')!

picture.fillStyle = '#f8f4ee'
picture.fillRect(0, 0, 560, 350)
picture.fillStyle = '#b55329'
picture.fillRect(48, 56, 22, 6)
picture.fillStyle = '#26201d'
picture.font = 'bold 28px system-ui'
picture.fillText('Página de exemplo', 48, 110)
picture.fillStyle = '#685b55'
picture.font = '18px system-ui'
picture.fillText('Conteúdo fictício para a prova do cartão.', 48, 148)
picture.fillStyle = '#e6d7c9'
for (const [size, offset] of [
  [445, 0],
  [415, 24],
  [330, 48],
] as const) {
  picture.fillRect(48, 198 + offset, size, 6)
}
const fixture = canvas.toDataURL('image/png')
const requests: BrowserLiveRequest[] = []
const listeners = new Set<() => void>()
let local: BrowserLiveTab = {
  id: 5,
  origin: 'https://sample-a.example/result?hidden=synthetic',
  profile: 'Synthetic title not for chat',
  step: 'open',
  paused: false,
  dockTab: 'fixture-a',
  execution: { operation: 'nuphos-final', turn: 'first-turn' },
  previewAllowed: true,
  captureRevision: 1,
}

Object.defineProperty(window, 'api', {
  value: {
    onBrowserLiveChanged(listener: () => void) {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    browserLive(request: BrowserLiveRequest) {
      requests.push(request)
      if (request.session !== 'local') throw new Error('Cloud asked for local controls')
      if (request.action === 'pause') local = { ...local, paused: true }
      if (request.action === 'resume') local = { ...local, paused: false, dockVisible: false }
      if (request.action === 'open') local = { ...local, dockVisible: true }

      return Promise.resolve({
        tabs: [local],
        frame: request.action === 'frame' ? fixture : undefined,
      })
    },
  },
})
Object.assign(window, { proofRequests: requests })

function exchange(session: 'local' | 'managed'): Message[] {
  const mode = session
  const domain = mode === 'managed' ? 'sample-b.example' : 'sample-a.example'

  return [
    { id: 'before', role: 'assistant', parts: [{ type: 'text', text: '…' }] },
    { id: 'question', role: 'user', parts: [{ type: 'text', text: '…' }] },
    {
      id: 'current',
      role: 'assistant',
      parts: Array.from({ length: 9 }, (_, i) => ({
        type: 'tool',
        toolCallId: i === 8 ? 'nuphos-final' : `nuphos-${i}`,
        toolName: 'local_browser',
        state: 'output-available',
        input: { action: i === 8 ? 'navigate' : 'look', mode },
        output: { mode, finished: true, ok: true, tab: 5, domain },
      })),
    },
  ]
}

export function Conversation({ session }: { session: 'local' | 'managed' }) {
  const [active, setActive] = useState(true)
  const messages = exchange(session)
  const { byMessage } = browserReplyActivity(messages, 'current')

  return (
    <section data-session={session} className="min-w-0 border border-line-control px-3 pb-2 pt-3">
      <div className="mb-2 flex justify-between">
        <h1 className="text-sm text-secondary">{session === 'local' ? 'A' : 'B'}</h1>
        <button type="button" data-end onClick={() => setActive(false)}>
          ■
        </button>
      </div>
      {messages.map(({ id }) => (
        <div key={id} data-message={id}>
          {byMessage.has(id) ? (
            <BrowserReply
              scope={{ session, team: 'fixture' }}
              steps={byMessage.get(id) ?? []}
              operation="nuphos-final"
              active={active}
            />
          ) : (
            <span className="text-tertiary">…</span>
          )}
        </div>
      ))}
    </section>
  )
}

createRoot(document.getElementById('root')!).render(
  <main className="mx-auto grid max-w-[66rem] gap-3 px-3 py-6 text-main min-[760px]:grid-cols-2">
    <Conversation session="local" />
    <Conversation session="managed" />
  </main>,
)
