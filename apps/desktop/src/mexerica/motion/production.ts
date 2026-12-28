import { textOf } from '../../components/channels/channelReply.ts'

import { readBoard } from './shotBoard.ts'
import { direction } from './phrasing.ts'
import { sambaPlan } from './samba.ts'
import { fixedTemplate, compactLaunch, launchPlan } from './launch.ts'
import { fitsBook, readBrand } from './book.ts'
import type { Asset, Shot, Production } from './productionTypes.ts'
import type { AgentPersistedMessage } from '../../api/agent-types'
import type { SoundCue } from './media/mix.ts'

export type { MediaKind, Shot, Production, Project } from './productionTypes.ts'
export const isSound = (a: Asset) => ['voz', 'musica', 'efeito'].includes(a.tipo)
export const isClip = (a: Asset) => a.tipo === 'video' || a.tipo === 'broll'
export const isPhoto = (a: Asset) => a.tipo === 'imagem'
export const voiceIds = (p: Production) =>
  new Set(p.ativos.filter((a) => a.tipo === 'voz').map((a) => a.id))
export function materials(p: Production) {
  const ids = new Set([...p.faixas.map((c) => c.id), ...p.cenas.map((c) => c.midia)])

  if (p.estilo === 'pulso') for (const id of ['antes', 'depois', 'mesa', 'show']) ids.add(id)

  if (p.estilo === 'encaixe') ids.add('logo')

  return p.ativos.filter((a) => ids.has(a.id))
}

function valid(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid Motion project')
}
function line(input: unknown, limit: number) {
  valid(typeof input === 'string' && input.length <= limit && !/\p{Cc}/u.test(input))

  return input.trim()
}
function id(value: unknown) {
  valid(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(value))

  return value
}
function range(n: unknown, max: number, min = 0) {
  valid(typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max)

  return n
}
function rows(input: unknown, max: number) {
  valid(Array.isArray(input) && input.length <= max)

  return input.map((item) => {
    valid(item && typeof item === 'object' && !Array.isArray(item))

    return item as Record<string, unknown>
  })
}
function asset(input: Record<string, unknown>): Asset {
  const tipo = line(input.tipo, 14) as Asset['tipo']

  const types = ['imagem', 'video', 'broll', 'voz', 'musica', 'efeito']

  valid([...types, 'motion', 'animacao', 'tipografia'].includes(tipo))
  const cost = input.custo as Record<string, unknown> | undefined
  const custo =
    cost === undefined
      ? undefined
      : { valor: range(cost.valor, 1e9), unidade: line(cost.unidade, 48) }

  if (custo) valid(custo.unidade)

  return {
    id: id(input.id),
    tipo,
    descricao: line(input.descricao ?? '', 500),
    modo: line(input.modo ?? '', 12),
    modelo: line(input.modelo ?? input.modeloSolicitado ?? '', 110),
    custo,
    duracao: input.duracao === undefined ? undefined : range(input.duracao, 120, 0.01),
  }
}
function cue(row: Record<string, unknown>, seconds: number, assets: Asset[]): SoundCue {
  const key = id(row.id)

  valid(assets.some((a) => isSound(a) && a.id === key))
  const inicio = range(row.inicio, seconds)
  const duracao = range(row.duracao, seconds, 0.001)

  valid(inicio + duracao <= seconds + 0.000001)

  return {
    id: key,
    inicio,
    duracao,
    corte: range(row.corte ?? 0, 120),
    ganho: range(row.ganho ?? 1, 8),
    ataque: range(row.ataque ?? 0.005, 30),
    cauda: range(row.cauda ?? 0.02, 30),
    pan: range(row.pan ?? 0, 1, -1),
    reverso: row.reverso === true,
  }
}
function defaultMix(assets: Asset[], shots: Shot[]) {
  return assets.filter(isSound).flatMap((a) => {
    const uses = shots.filter((c) => c.ativos.includes(a.id))

    if (!uses.length) return []
    const inicio = uses[0].inicio
    const duracao = Math.min(a.duracao ?? 30, uses[uses.length - 1].fim - inicio)

    return [
      {
        id: a.id,
        inicio,
        corte: 0,
        duracao,
        ataque: 0.005,
        cauda: 0.02,
        pan: 0,
        reverso: false,
        ganho: a.tipo === 'voz' ? 1 : 0.35,
      },
    ]
  })
}

// A message can never attach local files or authorize a generation.
export function parseProduction(value: unknown): Production {
  valid(value && typeof value === 'object')
  const input = value as Record<string, unknown>

  if (input.estilo === 'samba') return sambaPlan(input)
  if (input.estilo === 'lancamento') return launchPlan(input)
  const segundos = range(input.segundos, 30, 1)

  valid(
    Number.isInteger(segundos) &&
      (input.formato === '9:16' || (input.estilo === 'encaixe' && input.formato === '16:9')),
  )
  const objetivo = line(input.objetivo, 500)

  valid(objetivo)
  const ativos = rows(input.ativos, 64).map(asset)
  const byId = new Map(ativos.map((a) => [a.id, a]))

  valid(byId.size === ativos.length)
  const names = new Set<string>()
  let end = 0
  const cenas = rows(input.cenas, 30).map((c) => {
    const inicio = range(c.inicio, segundos)
    const fim = range(c.fim, segundos)
    const key = id(c.id)

    valid(inicio === end && fim - inicio >= 0.05 && !names.has(key))
    names.add(key)
    end = fim
    valid(Array.isArray(c.ativos) && c.ativos.length <= 64)
    const refs = c.ativos.map(id)

    valid(refs.every((k) => byId.has(k)))
    const visual = (k: string) => {
      const a = byId.get(k)

      return a && (isPhoto(a) || isClip(a))
    }
    const midia = c.midia !== undefined ? id(c.midia) : refs.find(visual)

    valid(!midia || (refs.includes(midia) && visual(midia)))

    const texto = line(c.texto ?? '', 160)

    valid(
      input.estilo === undefined ||
        (c.ritmo === undefined && c.ponte === undefined && c.ficha === undefined),
    )

    return {
      ...direction({ inicio, fim, texto }, c.ritmo, c.ponte, fim === segundos),
      ficha: readBoard(c.ficha, inicio, fim),
      id: key,
      objetivo: line(c.objetivo, 160),
      visual: line(c.visual ?? '', 500),
      prova: typeof c.prova === 'string' ? line(c.prova, 500) : undefined,
      transicao: typeof c.transicao === 'string' ? line(c.transicao, 500) : undefined,
      texto,
      fala: line(c.fala ?? '', 500),
      inicio,
      fim,
      ativos: refs,
      midia,
      valor: c.valor === undefined ? undefined : range(c.valor, 1e9),
      corte: range(c.corte ?? 0, 120),
    }
  })

  valid(end === segundos)
  const faixas =
    input.faixas === undefined
      ? defaultMix(ativos, cenas)
      : rows(input.faixas, 256).map((row) => cue(row, segundos, ativos))
  const estilo = input.estilo

  valid(
    estilo === undefined ||
      estilo === 'encaixe' ||
      estilo === 'pulso' ||
      estilo === 'loop' ||
      estilo === 'tipografia' ||
      estilo === 'dados',
  )
  if (estilo === 'encaixe') valid(fitsBook(segundos, cenas, byId.get('logo')?.tipo))
  if (estilo && estilo !== 'pulso' && estilo !== 'encaixe') valid(cenas.every((s) => !s.midia))
  if (estilo === 'loop') valid(cenas.length === 1)
  if (estilo === 'dados') valid(cenas.length <= 5 && cenas.every((s) => s.valor !== undefined))
  if (estilo === 'pulso') {
    valid(
      segundos === 20 &&
        cenas.map((c) => c.id).join(' ') ===
          'hora problema pedido reacao prova aceite virada chamada recompensa assinatura',
    )
    for (const k of ['mesa', 'show']) valid(ativos.some((a) => a.id === k && isClip(a)))
    for (const k of ['antes', 'depois']) valid(byId.get(k)?.tipo === 'imagem')
  }

  return {
    objetivo,
    direcao: line(input.direcao ?? '', 500),
    formato: input.formato,
    marca:
      estilo === 'encaixe' || (!estilo && input.marca !== undefined)
        ? readBrand(input.marca)
        : undefined,
    publico: typeof input.publico === 'string' ? line(input.publico, 500) : undefined,
    acao: typeof input.acao === 'string' ? line(input.acao, 500) : undefined,
    segundos,
    cenas,
    ativos,
    faixas,
    estilo,
  }
}

export function readProduction(message: AgentPersistedMessage, bot: string, text: string) {
  const sender = message.metadata?.sender

  if (
    sender?.type !== 'agent' ||
    sender.id !== bot ||
    message.stoppedByUser ||
    text.length > 64000 ||
    !text.includes('mexerica-producao')
  )
    return null
  const block =
    /(?:^|\n)```mexerica-producao[ \t]*\r?\n([^\x60]{1,56000})\r?\n```[ \t]*(?:\r?\n|$)/u.exec(text)

  if (!block) return null
  try {
    const input = JSON.parse(block[1])

    if (fixedTemplate(input?.estilo) && Object.hasOwn(input, 'volumes')) return null

    return { id: message.id, block: block[0], plan: parseProduction(input), input }
  } catch {
    return null
  }
}

export function latestProduction(
  messages: AgentPersistedMessage[],
  bot: string,
  selected?: string,
) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]

    if ((selected && message.id !== selected) || message.metadata?.sender?.id !== bot) continue
    const offer = readProduction(message, bot, textOf(message))

    if (offer) return offer
  }

  return null
}

export function productionRequest(
  command: string,
  plan: Production,
  scene: string,
  asset?: string,
) {
  return `/${command} ${JSON.stringify({
    mode: 'preview-only',
    cena: scene,
    ativo: asset,
    projeto: fixedTemplate(plan.estilo) ? compactLaunch(plan) : parseProduction(plan),
  })}`
}
