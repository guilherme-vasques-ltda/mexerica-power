// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Paint instrument for the chat text path, with fictitious replies and no provider:
// it times "delta received -> text painted" and "end received -> final state painted".
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { createRoot } from 'react-dom/client'

import type { Message, Tab } from '../../src/components/agent/panel/model'
import type { TextStreamBuffer } from '../../src/components/agent/panel/streamBuffer'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const historySize = Number(params.get('history') ?? '30')

localStorage.setItem('nuphos.locale', 'pt-BR')
document.documentElement.classList.add(theme)
Object.assign(window, { api: { agentNotifyStopped: () => Promise.resolve() } })

const { useTextStreaming } = await import('../../src/components/agent/panel/useTextStreaming')
const { AssistantMessage } = await import('../../src/components/agent/panel/AssistantMessage')

await import('../../src/index.css')

const PARAGRAPHS = [
  'Li o arquivo de configuração e encontrei **duas** chaves repetidas. A segunda sobrescreve a primeira, então o valor final fica errado.',
  'Passos que segui:\n\n1. Abri o projeto.\n2. Rodei os testes.\n3. Corrigi o nome da chave.',
  'Trecho alterado:\n\n```ts\nconst limite = 30\nexport function pronto(n: number) {\n  return n >= limite\n}\n```',
  'Veja [o guia de exemplo](https://example.com/guia) para os detalhes. Nada foi enviado para fora.',
]

function historyMessage(i: number): Message {
  return i % 2 === 0
    ? {
        id: `u${String(i)}`,
        role: 'user',
        createdAt: i,
        parts: [{ type: 'text', text: `Pergunta ${String(i)}: o que mudou?` }],
      }
    : {
        id: `a${String(i)}`,
        role: 'assistant',
        createdAt: i,
        parts: [{ type: 'text', text: PARAGRAPHS.join('\n\n') }],
      }
}

const STREAM = 'live'
const initialTab = {
  id: 'tab',
  streamId: STREAM,
  sessionId: 'demo',
  connected: true,
  messages: Array.from({ length: historySize }, (_, i) => historyMessage(i)),
} as unknown as Tab

type Probe = { kind: 'delta' | 'end'; marker: string; at: number }
const probes: Probe[] = []
const results: { kind: string; ms: number }[] = []
let ended = 0
let turn = 0

function settlePaint(probe: Probe) {
  requestAnimationFrame(() => {
    const channel = new MessageChannel()

    channel.port1.onmessage = () =>
      results.push({ kind: probe.kind, ms: performance.now() - probe.at })
    channel.port2.postMessage(null)
  })
}

function checkProbes(container: HTMLElement) {
  if (probes.length === 0) return
  const text = container.textContent ?? ''
  const endedNow = container.dataset.ended === String(ended)

  for (let i = probes.length - 1; i >= 0; i -= 1) {
    const probe = probes[i]
    const seen = probe.kind === 'end' ? endedNow : text.includes(probe.marker)

    if (seen) {
      probes.splice(i, 1)
      settlePaint(probe)
    }
  }
}

export function App() {
  const [tabs, setTabs] = React.useState<Tab[]>([initialTab])
  const [endCount, setEndCount] = React.useState(0)
  const [live, setLive] = React.useState(true)
  const tabsRef = React.useRef(tabs)
  const textBuffersRef = React.useRef(new Map<string, TextStreamBuffer>())
  const containerRef = React.useRef<HTMLDivElement>(null)

  React.useLayoutEffect(() => {
    tabsRef.current = tabs
  }, [tabs])
  React.useLayoutEffect(() => {
    if (containerRef.current) checkProbes(containerRef.current)
  })

  const streaming = useTextStreaming({
    queueTranscriptSync: () => undefined,
    setTabs,
    tabsRef,
    teamIdRef: { current: 'demo' },
    textBuffersRef,
  } as never)

  React.useEffect(() => {
    const end = () => {
      if (streaming.deferEndUntilTextDrained(STREAM, end)) return
      streaming.flushTextBuffer(STREAM)
      ended += 1
      setEndCount(ended)
      setLive(false)
    }

    Object.assign(window, {
      pacing: {
        delta(text: string, marker?: string) {
          if (marker) probes.push({ kind: 'delta', marker, at: performance.now() })
          streaming.enqueueTextDelta(STREAM, text)
        },
        end() {
          probes.push({ kind: 'end', marker: '', at: performance.now() })
          end()
        },
        newTurn() {
          turn += 1
          setLive(true)
          setTabs((prev) =>
            prev.map((tab) => ({
              ...tab,
              messages: [
                ...tab.messages,
                {
                  id: `q${String(turn)}`,
                  role: 'user' as const,
                  parts: [{ type: 'text' as const, text: 'Continue, por favor.' }],
                },
              ].slice(-historySize - 1),
            })),
          )
        },
        results: () => results.splice(0),
        pendingTimers: () => textBuffersRef.current.size,
      },
    })
  }, [streaming])

  const messages = tabs[0].messages

  return (
    <div
      ref={containerRef}
      data-ended={String(endCount)}
      style={{ height: '100vh', overflow: 'auto', padding: 16 }}
      className="bg-sheet text-primary"
    >
      {messages.map((message, i) =>
        message.role === 'assistant' ? (
          <AssistantMessage
            key={message.id}
            message={message}
            streaming={live && i === messages.length - 1}
            now={0}
          />
        ) : (
          <p key={message.id}>
            {message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')}
          </p>
        ),
      )}
      <textarea aria-label="Mensagem" id="composer" style={{ width: '100%' }} />
    </div>
  )
}

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <QueryClientProvider client={new QueryClient()}>
      <App />
    </QueryClientProvider>,
  )
