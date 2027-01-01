// `desenhar_telas`: HTML screens in, PNGs out, drawn by the person's own Desktop, so it works on
// an AI with no terminal. Only for the Agent's owner, in their own conversation with it.
import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'
import { botOfConversation } from '@/mexerica/bot-storage/bots'
import { areaTurn } from '@/mexerica/personal-areas-tools/gate'

import { keepScreen, REPLY_IMAGE_PREFIX, shareScreen } from './deliver'
import { drawingHosts, drawOnDevice } from './device'
import { screenPhotos } from './photos'
import { prepareScreen } from './screen'

import type { Kept } from './deliver'
import type { DrawAnswer, ScreenSize } from './device'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { StorageBot } from '@/mexerica/bot-storage/bots'
import type { ToolHandler, ToolResult } from '@/lib/mcp/protocol'

const SIZES = {
  '1080x1350': { width: 1080, height: 1350 },
  '1080x1920': { width: 1080, height: 1920 },
  '1080x1080': { width: 1080, height: 1080 },
  '1280x720': { width: 1280, height: 720 },
} satisfies Record<string, ScreenSize>

/** Past this no new screen starts, so the call ends with what it has. */
const BUDGET_MS = 3 * 60_000

const input = z.strictObject({
  tamanho: z.enum(Object.keys(SIZES) as [keyof typeof SIZES]),
  telas: z
    .array(
      z
        .string()
        .min(1)
        .max(4 * 1024 * 1024),
    )
    .min(1)
    .max(20),
})

/** The packages that get these tools. */
export const SCREEN_PACKAGES: ReadonlySet<string> = new Set(['instapera', 'tubacate'])

export const SCREEN_DEFINITIONS = [
  {
    name: 'desenhar_telas',
    description:
      "Turn HTML screens into PNGs on the person's computer, one item per screen (1 to 20). Each screen is a whole page of exactly the chosen size, with inline CSS and no scripts or network. Fonts already there: Nunito, Fraunces, Anton, 'Archivo Black'; any other text falls back to a computer font and is reported. A photo or logo goes as src=\"foto:<id>\" or url(foto:<id>), with an id from listar_fotos. Returns each image as Markdown to paste in your reply, warnings naming the screen, and after the text a small copy of each drawn screen, in order, for you to look at before answering. It publishes nothing.",
    inputSchema: toolInputJsonSchema(input),
  },
  {
    name: 'listar_fotos',
    description:
      'List the photos and logos a screen may show: PNG, JPEG or WebP attached in this conversation or kept in your files. Returns id and name.',
    inputSchema: toolInputJsonSchema(z.strictObject({})),
  },
]

const OWNER_ONLY =
  'owner_only: screens are drawn only for the person who owns this Agent, in their own conversation with it. If they just answered a card, ask them to send you a message here and draw in that turn'
const NO_COMPUTER = {
  off: 'sem_computador: nenhum computador da pessoa está ligado. Peça para abrir o Mexerica no computador e entregue os textos e a legenda assim mesmo.',
  outdated:
    'computador_desatualizado: o Mexerica do computador ligado não desenha telas. Peça para atualizar o app e entregue os textos e a legenda assim mesmo.',
}
const FAILURES = {
  offline: 'o computador parou de responder',
  too_large: 'a imagem ficou grande demais; use fotos menores',
  timeout: 'o desenho passou do tempo',
  failed: 'o computador não conseguiu desenhar',
}
const KEPT: Record<Kept, string> = {
  saved: "Cópias guardadas nos arquivos do Agente, pasta 'artifacts'.",
  off: 'Arquivos do Agente desligados: nada foi guardado e as imagens somem em 24 h. Avise a pessoa.',
  no_space:
    'Sem espaço nos arquivos: nem tudo foi guardado, e o resto some em 24 h. Avise a pessoa.',
  failed:
    'Nem tudo pôde ser guardado nos arquivos; o que ficou de fora some em 24 h. Avise a pessoa.',
}
const NEXT =
  'Cole na resposta as linhas em "imagem", no máximo 8 por resposta; se houver mais, mande as outras na resposta seguinte. Se você responder com channel_post, passe os "grupo" em files. Diga cada aviso com o número da tela, ou corrija o HTML e desenhe de novo. Nada foi publicado.'

export const screenDeps = {
  turn: areaTurn,
  bot: botOfConversation,
  hosts: drawingHosts,
  draw: drawOnDevice,
  photos: screenPhotos,
  share: shareScreen,
  keep: keepScreen,
  now: () => Date.now(),
}
export type ScreenDeps = typeof screenDeps

async function owner(ctx: PreviewToolContext, deps: ScreenDeps): Promise<StorageBot | null> {
  if (!(await deps.turn(ctx))) return null
  const bot = await deps.bot(ctx.sessionId, ctx.teamId)

  return bot?.userId === ctx.userId ? bot : null
}

/** Tries the person's computers in turn while the one asked is gone. */
async function onAnyHost(
  ctx: PreviewToolContext,
  hosts: string[],
  message: string,
  deps: ScreenDeps,
): Promise<DrawAnswer> {
  let result: DrawAnswer = { error: 'offline' }

  for (const deviceId of hosts) {
    result = await deps.draw({ teamId: ctx.teamId, userId: ctx.userId, deviceId }, message)
    if (!('error' in result) || result.error !== 'offline') break
  }

  return result
}

const describeFailure = ({ tela, motivo }: { tela: number; motivo: string }) =>
  `tela ${String(tela)}: ${motivo}`

/**
 * The text, then each drawn screen to look at. Without `structuredContent`: an AI that is given it
 * reads it instead of the content, and the pictures would be lost.
 */
function withPictures(result: ToolResult, pictures: string[]): ToolResult {
  if (!pictures.length) return result

  return {
    content: [
      ...result.content,
      ...pictures.map((data) => ({ type: 'image' as const, data, mimeType: 'image/jpeg' })),
    ],
  }
}

async function draw(ctx: PreviewToolContext, args: Record<string, unknown>, deps: ScreenDeps) {
  const parsed = input.safeParse(args)

  if (!parsed.success)
    return toolError(
      `invalid_screen_input: pass tamanho (${Object.keys(SIZES).join(', ')}) and 1 to 20 screens of HTML.`,
    )
  const bot = await owner(ctx, deps)

  if (!bot) return toolError(OWNER_ONLY)
  const hosts = await deps.hosts(ctx.userId)

  if (hosts.state !== 'ready') return toolError(NO_COMPUTER[hosts.state])
  const size = SIZES[parsed.data.tamanho]
  const photos = parsed.data.telas.some((html) => html.includes('foto:'))
    ? await deps.photos(ctx, bot)
    : []
  const started = deps.now()
  const telas: Record<string, unknown>[] = []
  const falharam: { tela: number; motivo: string }[] = []
  let kept: Kept = 'saved'
  const previews: string[] = []

  for (const [at, html] of parsed.data.telas.entries()) {
    const tela = at + 1
    const fail = (motivo: string) => falharam.push({ tela, motivo })

    if (deps.now() - started > BUDGET_MS) {
      fail('não houve tempo; peça esta de novo')
      continue
    }
    try {
      const screen = await prepareScreen(html, size, photos)

      if ('error' in screen) {
        fail(screen.error)
        continue
      }
      const result = await onAnyHost(ctx, hosts.ready, screen.message, deps)

      if ('error' in result) {
        fail(FAILURES[result.error])
        continue
      }
      const name = `tela-${String(tela).padStart(2, '0')}.png`
      const grupo = await deps.share(ctx, name, result.png)
      const saved = await deps.keep(bot, name, result.png)

      if (saved !== 'saved') kept = saved
      telas.push({
        tela,
        imagem: `![tela ${String(tela)}](${REPLY_IMAGE_PREFIX}${grupo})`,
        grupo,
        avisos: [...screen.warnings, ...result.warnings],
      })
      if (result.preview) previews.push(result.preview)
    } catch (error) {
      logError('mexerica.screen_render.failed', error, { session_id: ctx.sessionId })
      fail('não deu para entregar esta tela')
    }
  }
  if (!telas.length) return toolError(`nenhuma_tela: ${falharam.map(describeFailure).join('; ')}`)

  return withPictures(
    toolResult({ telas, falharam, arquivos: KEPT[kept], instrucao: NEXT }),
    previews,
  )
}

async function list(ctx: PreviewToolContext, deps: ScreenDeps) {
  const bot = await owner(ctx, deps)

  if (!bot) return toolError(OWNER_ONLY)
  const photos = await deps.photos(ctx, bot)

  return toolResult({ fotos: photos.map(({ id, nome, origem }) => ({ id, nome, origem })) })
}

export function screenHandlers(
  ctx: PreviewToolContext,
  deps: ScreenDeps = screenDeps,
): Record<string, ToolHandler> {
  return {
    desenhar_telas: (args) => draw(ctx, args, deps),
    listar_fotos: () => list(ctx, deps),
  }
}
