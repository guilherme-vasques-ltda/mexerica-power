// A picture for each option on the real question cards, with fictitious data and pictures drawn
// here: ?theme=light|dark, ?locale=pt-BR|ur, ?surface=chat|inbox and
// ?scene=covers|board|broken|several|closed. `window.decided` keeps what was sent and
// `window.reads` what was read.
import '@fontsource-variable/nunito'

import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { AgentConversation, AgentInputRequest } from '../../src/api/agent-types'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const locale = params.get('locale') ?? 'pt-BR'

localStorage.clear()
localStorage.setItem('nuphos.locale', locale)
localStorage.setItem('atlas.theme', theme)
document.documentElement.classList.toggle('light', theme === 'light')
if (locale === 'ur') document.documentElement.dir = 'rtl'

const id = (letter: string) => letter.repeat(24)

function cover(draw: CanvasRenderingContext2D, x: number, [top, bottom]: string[], title: string) {
  const sky = draw.createLinearGradient(0, 0, 0, 800)

  sky.addColorStop(0, top)
  sky.addColorStop(1, bottom)
  draw.fillStyle = sky
  draw.fillRect(x, 0, 600, 800)
  draw.fillStyle = '#fff6'
  draw.beginPath()
  draw.arc(x + 300, 430, 150, 0, Math.PI * 2)
  draw.fill()
  draw.fillStyle = '#fff'
  draw.font = 'bold 84px sans-serif'
  draw.textAlign = 'center'
  draw.fillText(title, x + 300, 180)
  draw.font = '40px sans-serif'
  draw.fillText('Guia de verão', x + 300, 740)
}

function picture(fileId: string) {
  const canvas = document.createElement('canvas')
  const board = fileId === id('c')

  canvas.width = board ? 1200 : 600
  canvas.height = 800
  const draw = canvas.getContext('2d')!

  if (board) {
    cover(draw, 0, ['#1d6b4f', '#8fd0a8'], 'Versão A')
    cover(draw, 600, ['#3b2a6b', '#c49bd9'], 'Versão B')
  } else if (fileId === id('b')) cover(draw, 0, ['#0b4a78', '#4fb3c4'], 'Mar aberto')
  else cover(draw, 0, ['#b4331d', '#f6a12b'], 'Pôr do sol')

  return new Promise<Uint8Array>((resolve) => {
    canvas.toBlob((blob) => void blob!.arrayBuffer().then((b) => resolve(new Uint8Array(b))))
  })
}

const decided: unknown[] = []
const reads: unknown[] = []
let offline = 2 // the read and its one automatic retry
const calls: Record<string, (args: never) => unknown> = {
  fileTransferReadOne: (args: { fileId: string; sessionId: string }) => {
    reads.push(args)
    if (args.fileId === id('d')) return Promise.resolve(null)
    if (args.fileId === id('e') && offline > 0) {
      offline -= 1

      return Promise.reject(new Error('offline'))
    }

    return picture(args.fileId)
  },
}

Object.assign(window, {
  decided,
  reads,
  api: new Proxy({} as Record<string, unknown>, {
    get: (_target, key) =>
      typeof key !== 'string' || key === 'then'
        ? undefined
        : // A subscription hands back how to leave it; everything else answers nothing.
          (calls[key] ??
          (/^(on|claim)[A-Z]/.test(key) ? () => () => undefined : () => Promise.resolve(null))),
  }),
})

const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../src/lib/query/client')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { BotChatQuestion } = await import('../../src/components/channels/BotChatQuestions')
const { DecisionCard } = await import('../../src/views/inbox/DecisionCard')
const { ChoiceCard } = await import('../../src/components/agent/panel/ChoiceCard')
const { CardConversationContext } =
  await import('../../src/components/agent/panel/connectCardContext')
const { ClosedOptionDetailsContext, DecisionAnswersContext } =
  await import('../../src/components/agent/panel/decisionAnswers')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('../../src/mexerica/theme/rtl.css')

const image = (
  letter: string,
  alt: string,
  crop?: { x: number; y: number; width: number; height: number },
) => ({
  groupId: id('f'),
  fileId: id(letter),
  contentType: 'image/png',
  alt,
  ...(crop && { crop }),
})
const half = (x: number) => ({ x, y: 0, width: 0.5, height: 1 })
const covers = {
  question: 'Qual capa usar no guia?',
  options: ['Pôr do sol', 'Mar aberto', 'Só o título'],
  optionDetails: [
    {
      option: 'Pôr do sol',
      effect: 'Cores quentes, combina com a campanha de dezembro.',
      image: image('a', 'Capa laranja com o sol no centro'),
    },
    {
      option: 'Mar aberto',
      effect: 'Cores frias, destaca o título.',
      image: image('b', 'Capa azul com o sol sobre o mar'),
    },
    { option: 'Só o título', effect: 'Sai mais rápido, sem ilustração.' },
  ],
}
const board = {
  question: 'Qual recorte da prancha vira a capa?',
  options: ['Versão A', 'Versão B'],
  optionDetails: [
    {
      option: 'Versão A',
      effect: 'Metade esquerda da prancha.',
      image: image('c', 'Capa verde', half(0)),
    },
    {
      option: 'Versão B',
      effect: 'Metade direita da prancha.',
      image: image('c', 'Capa roxa', half(0.5)),
    },
  ],
}
const broken = {
  question: 'Qual destas entra no anúncio?',
  options: ['Foto da loja', 'Foto da equipe'],
  optionDetails: [
    {
      option: 'Foto da loja',
      effect: 'A que você enviou em novembro.',
      image: image('d', 'Fachada da loja com o letreiro aceso, vista da calçada'),
    },
    {
      option: 'Foto da equipe',
      effect: 'Tirada na última reunião.',
      image: image('e', 'Equipe reunida no balcão'),
    },
  ],
}
const several = [
  { ...covers, multiSelect: false },
  { ...board, multiSelect: false },
  { question: 'Publicar quando?', options: ['Segunda', 'Sexta'], multiSelect: false },
]

const scene = params.get('scene') ?? 'covers'
const asked =
  scene === 'several'
    ? { question: 'Fechar o guia de verão', options: [], questions: several }
    : { covers, board, broken, closed: covers }[scene as 'covers']
const request: AgentInputRequest = {
  id: 'q1',
  category: 'preference',
  askedAt: new Date(Date.now() - 120_000).toISOString(),
  status: 'open',
  ...asked,
}
const conversation = {
  sessionId: 'bot-1',
  title: 'Bot da Loja',
  canManage: true,
} as AgentConversation
const nothing = () => undefined
const decide = (...args: unknown[]) => {
  decided.push(args)
}

export function Card() {
  const [left, setLeft] = useState(false)

  if (left) return null
  if (scene === 'closed')
    return (
      <CardConversationContext.Provider value={{ teamId: 'team', sessionId: 'bot-1' }}>
        <DecisionAnswersContext.Provider value={new Map([['call-1', { option: 'Mar aberto' }]])}>
          <ClosedOptionDetailsContext.Provider value={new Map([['q1', covers]])}>
            <ChoiceCard
              toolCallId="call-1"
              requestId="q1"
              category="preference"
              question={covers.question}
              options={covers.options}
              state="closed"
            />
          </ClosedOptionDetailsContext.Provider>
        </DecisionAnswersContext.Provider>
      </CardConversationContext.Provider>
    )
  if (params.get('surface') === 'inbox')
    return (
      <DecisionCard
        teamId="team"
        conversation={conversation}
        bot={undefined}
        request={request}
        keys
        // As in the Inbox: the answered question leaves the list.
        onAnswer={(answer) => {
          decide(answer)
          setLeft(true)
        }}
        onSnooze={decide}
        onDismiss={decide}
        onOpenSource={nothing}
      />
    )

  return (
    <BotChatQuestion
      request={{ sessionId: 'bot-1', title: 'Bot da Loja', inputRequest: request }}
      teamId="team"
      dismissible
      onOpenSession={nothing}
      onAnswer={decide}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <div className="min-h-screen bg-canvas p-6 text-main">
        <div className="mx-auto max-w-[680px]">
          <Card />
        </div>
      </div>
    </ThemeProvider>
  </QueryClientProvider>,
)
