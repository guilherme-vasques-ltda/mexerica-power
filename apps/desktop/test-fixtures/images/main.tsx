// Images with made-up data, for screenshots: vite --config vite.images-preview.config.mjs
// ?screen=batch (?state=preparing|approved|refused|expired|unpriced). ?theme=dark, ?lang=en, ?style=classic, ?screen=settings|bot|chat|key (?state=empty for no key),
// and for the chat ?state=waiting|running|uncertain|ready|failed|canceled. Nothing leaves this page.
import '@fontsource-variable/nunito'

import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { ImageOp } from '../../src/mexerica/images/window-api'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const screen = params.get('screen') ?? 'settings'
const shown = params.get('state')
const orderId = '3f2b8c1e-5a4d-4e6f-8a7b-1c2d3e4f5a6b'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
document.documentElement.classList.add(theme)

let state = {
  keys:
    shown === 'empty'
      ? []
      : [{ provider: 'fal', last4: 'k9q2', status: 'ok', checkedAt: '2026-12-21T00:00:00Z' }],
  bots: ['b1'],
}
let grants = ['b1']
let order = {
  id: orderId,
  botId: 'b1',
  teamId: 't1',
  prompt:
    'Um farol antigo no alto de um penhasco ao entardecer, mar calmo, céu laranja e roxo, estilo aquarela',
  size: 'landscape',
  width: 1024,
  height: 768,
  maxCostUsd: 0.003,
  digest: 'exemplo',
  state: shown ?? 'waiting',
  mayHaveCharged: !['waiting', 'canceled'].includes(shown ?? 'waiting'),
  ...(shown === 'failed' ? { problem: 'blocked' } : {}),
  file: { id: 'f1', name: 'farol.jpg', type: 'image/jpeg' },
}

/** A drawing made here, standing in for the finished image. */
async function drawing() {
  const canvas = document.createElement('canvas')

  canvas.width = order.width
  canvas.height = order.height
  const pen = canvas.getContext('2d')!
  const sky = pen.createLinearGradient(0, 0, 0, 520)

  sky.addColorStop(0, '#5b4a8a')
  sky.addColorStop(1, '#f2a65a')
  pen.fillStyle = sky
  pen.fillRect(0, 0, 1024, 520)
  pen.fillStyle = '#ffe3a8'
  pen.arc(300, 470, 60, 0, Math.PI * 2)
  pen.fill()
  pen.fillStyle = '#2f5d7c'
  pen.fillRect(0, 520, 1024, 248)
  pen.fillStyle = '#3b3340'
  pen.beginPath()
  pen.moveTo(560, 768)
  pen.lineTo(680, 480)
  pen.lineTo(1024, 440)
  pen.lineTo(1024, 768)
  pen.fill()
  pen.fillStyle = '#f7f1e8'
  pen.fillRect(800, 220, 70, 240)
  pen.fillStyle = '#c8443a'
  pen.fillRect(800, 290, 70, 45)
  pen.fillRect(800, 380, 70, 45)
  pen.fillRect(790, 180, 90, 40)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg'))

  return new Uint8Array(await blob!.arrayBuffer())
}

const prompts = [
  'Uma feira ao amanhecer. A câmera avança devagar entre as bancas de tangerina.',
  'Close nas mãos do feirante, que descasca uma tangerina. Luz quente e lateral.',
  'A feira vista de cima, com os toldos laranja se abrindo.',
]
let batch = {
  id: orderId,
  state: !shown || shown === 'unpriced' ? 'waiting' : shown,
  count: 3,
  digest: 'exemplo',
  costUsd: shown === 'unpriced' ? null : 3.69,
  items: prompts.map((prompt) => ({
    model: 'kling/v4.5-preview/reference-to-video',
    prompt,
    settings: [
      { name: 'duration', value: '5' },
      { name: 'resolution', value: '1080p' },
    ],
    files: 1,
  })),
}

function images(op: ImageOp) {
  switch (op.kind) {
    case 'batch':
      return batch
    case 'approveBatch':
    case 'refuseBatch':
      batch = { ...batch, state: op.kind === 'approveBatch' ? 'approved' : 'refused' }

      return batch
    case 'offer':
      return { images: { model: 'FLUX.1 [schnell]', sizes: ['square'], perDay: 10 } }
    case 'order':
      return order
    case 'confirm':
      order = { ...order, state: 'running', mayHaveCharged: true }

      return order
    case 'cancel':
      order = { ...order, state: 'canceled' }

      return order
    case 'removeKey':
      state = { ...state, keys: [] }

      return state
    case 'bot': {
      const others = state.bots.filter((id) => id !== op.botId)

      state = { ...state, bots: op.allowed ? [...others, op.botId] : others }

      return state
    }
    case 'grants':
      return { bots: grants, perDay: 50 }
    case 'grant':
      return {
        botId: op.sessionId,
        allowed: grants.includes(op.sessionId),
        key: state.keys.length > 0,
        perDay: 50,
      }
    case 'setGrant':
      grants = grants.filter((id) => id !== op.sessionId)
      if (op.allowed) grants.push(op.sessionId)

      return { botId: op.sessionId, allowed: op.allowed, key: true, perDay: 50 }
    case 'state':
    case 'saveKey':
    case 'testKey':
      return state
  }
}

const known: Record<string, (...args: never[]) => unknown> = {
  apiUrlSync: () => 'https://imagens.exemplo.test',
  mexericaImages: async (op: ImageOp) => images(op),
  mexericaBotStorageBytes: drawing,
}

Object.assign(window, {
  api: new Proxy(known, {
    get: (target, name: string) => target[name] ?? (() => Promise.resolve(null)),
  }),
})
await import('../../src/index.css')
if (params.get('style') === 'classic') {
  await import('../../src/mexerica/theme/classic.css')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
}
const { queryClient } = await import('../../src/lib/query/client')
const { queryKeys } = await import('../../src/lib/query/keys')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { ImageSettingsSection } = await import('../../src/mexerica/images/ImageSettingsSection')
const { BotImagesSection } = await import('../../src/mexerica/images/BotImagesSection')
const { KeyRequestCard } = await import('../../src/mexerica/images/FalKeyCard')
const { CardConversationContext, ConnectCardContext } =
  await import('../../src/components/agent/panel/connectCardContext')
const { FalBatchToolPart } = await import('../../src/mexerica/images/FalBatchCard')
const { ImageOrderToolPart } = await import('../../src/mexerica/images/ImageOrderCard')

queryClient.setQueryDefaults(queryKeys.agentSessions('t1'), { staleTime: Infinity })
queryClient.setQueryData(
  queryKeys.agentSessions('t1'),
  ['Bot de Suporte', 'Bot de Notas', 'Bot de Relatórios'].map((title, index) => ({
    sessionId: `b${index + 1}`,
    title,
    avatar: '05-rembrandt',
    isOwner: true,
  })),
)

const part = { toolName: 'mexerica_image_order', input: { mexericaImageOrder: { orderId } } }
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <CurrentUserContext.Provider value={{ id: 'u1' } as never}>
        <div className="flex min-h-screen bg-appBg text-main">
          <main className="m-2 min-w-0 flex-1 rounded-2xl border border-main bg-main">
            <div className="mx-auto max-w-[640px] px-8 py-10">
              {screen === 'bot' ? (
                <BotImagesSection teamId="t1" bot="b1" owned />
              ) : screen === 'key' ? (
                <CardConversationContext.Provider
                  value={{ teamId: 't1', sessionId: 'b2', name: 'Mexerica Motion' }}
                >
                  <ConnectCardContext.Provider
                    value={{ send: () => true, dismiss: () => Promise.resolve(true) }}
                  >
                    <KeyRequestCard
                      toolCallId="c1"
                      name="FAL_KEY"
                      reason="Para gerar o vídeo da abertura que você aprovou."
                      state="open"
                    />
                  </ConnectCardContext.Provider>
                </CardConversationContext.Provider>
              ) : screen === 'batch' ? (
                <ConnectCardContext.Provider value={{ send: () => true }}>
                  <FalBatchToolPart
                    part={{
                      toolName: 'mexerica_fal_batch',
                      input: { mexericaFalBatch: { batchId: orderId } },
                    }}
                  />
                </ConnectCardContext.Provider>
              ) : screen === 'chat' ? (
                <ImageOrderToolPart part={part} />
              ) : (
                <ImageSettingsSection userId="u1" teamId="t1" />
              )}
            </div>
          </main>
        </div>
      </CurrentUserContext.Provider>
    </ToastProvider>
  </QueryClientProvider>,
)
