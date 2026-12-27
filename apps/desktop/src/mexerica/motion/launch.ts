import { sambaPlan } from './samba.ts'

import type { Production } from './production.ts'

export const eventLimits = { nome: 24, local: 18, quando: 20, url: 24 }
export type LaunchEvent = Record<keyof typeof eventLimits, string>
const sample: LaunchEvent = {
  nome: 'Feira do Pomar',
  local: 'Praça do Sol',
  quando: 'Sábado, às 9h',
  url: 'mexerica.app',
}

// The timing and artwork belong to the client. A proposal only describes the copy.
const shots = [
  ['gancho', 0, 24, 'Apresentar o time', 'Seu time cresceu.'],
  ['promessa', 2.55, 42, 'Apresentar o Mexerica', 'Bots de IA no chat da sua equipe.'],
  ['pedido', 5, 36, 'Pedir o mapa', 'Lume, faz o mapa da feira?'],
  ['pergunta', 6.84, 24, 'Confirmar a entrada', 'Onde é a entrada?'],
  ['resposta', 8.3, 22, 'Indicar o local', 'Na Praça do Sol!'],
  ['arquivo', 9.82, 20, 'Receber o arquivo', 'Mapa da feira'],
  ['mapa', 11.5, 28, 'Abrir o mapa', 'Da conversa pro mapa.'],
  ['reacao', 15, 18, 'Mostrar a reação', 'Agora sim!'],
  ['convite', 17.5, 25, 'Mostrar o convite', 'Nina fez o convite.'],
  ['site', 19, 25, 'Mostrar o site', 'Caju criou o site.'],
  ['assinatura', 20.5, 28, 'Convidar a experimentar', 'Monte seu time.'],
] as const
const tracks = ['voz', 'musica', 'efeito'] as const

export const copyLimits = Object.fromEntries(shots.map(([id, , max]) => [id, max]))

function fields(value: unknown, allowed: string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !allowed.includes(k))
  )
    throw new Error('Invalid launch fields')

  return value as Record<string, unknown>
}

// Keep typed copy on one line and inside the chat's fenced project block.
export function cleanTemplateText(value: string) {
  return value.replace(/[`\p{Cc}]/gu, '')
}

function copy(value: unknown, fallback: string, max: number) {
  if (value === undefined) return fallback
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    cleanTemplateText(value) !== value
  )
    throw new Error('Invalid launch copy')

  return value.trim()
}
export function locationReply(local: string) {
  return local === sample.local ? 'Na Praça do Sol!' : local
}

export function launchPlan(value: unknown = { estilo: 'lancamento' }): Production {
  const {
    estilo,
    formato = '9:16',
    evento = {},
    textos = {},
    volumes = {},
  } = fields(value, ['estilo', 'formato', 'evento', 'textos', 'volumes'])

  if (estilo !== 'lancamento' || (formato !== '9:16' && formato !== '16:9'))
    throw new Error('Invalid launch format')
  const input = fields(evento, Object.keys(sample))
  const details = { ...sample }

  for (const key of Object.keys(sample) as (keyof LaunchEvent)[])
    details[key] = copy(input[key], sample[key], eventLimits[key])
  const words = fields(textos, Object.keys(copyLimits))
  const mix = fields(volumes, [...tracks])
  const cenas = shots.map(([id, inicio, max, objetivo, fallback], i) => {
    const texto = copy(words[id], id === 'resposta' ? locationReply(details.local) : fallback, max)

    return {
      id,
      inicio,
      fim: shots[i + 1]?.[1] ?? 24,
      objetivo,
      texto,
      visual: texto,
      ativos: ['motion'],
      fala: '',
      corte: 0,
    }
  })

  return {
    estilo,
    formato,
    evento: details,
    segundos: 24,
    objetivo: `Mexerica · ${details.nome}`,
    direcao: `${cenas[0].texto} ${cenas[1].texto} ${cenas[10].texto}`,
    cenas,
    ativos: [
      { id: 'motion', tipo: 'motion', modo: 'local', descricao: '' },
      ...tracks.map((tipo) => ({ id: tipo, tipo, modo: 'local', descricao: '', duracao: 24 })),
    ],
    faixas: tracks.map((id) => {
      const ganho = mix[id] === undefined ? 1 : mix[id]

      if (typeof ganho !== 'number' || !Number.isFinite(ganho) || ganho < 0 || ganho > 1)
        throw new Error('Invalid track level')

      return { id, inicio: 0, duracao: 24, corte: 0, ganho }
    }),
  }
}

export const fixedTemplate = (style: unknown) => style === 'lancamento' || style === 'samba'

export function compactLaunch(plan: Production) {
  const { estilo, formato, evento } = plan
  const textos = Object.fromEntries(plan.cenas.map((s) => [s.id, s.texto]))

  if (estilo !== 'samba') return { estilo, formato, evento, textos }
  const ritmos = plan.cenas.filter((s) => s.ritmo).map((s) => [s.id, s.ritmo])
  const fichas = plan.cenas.filter((s) => s.ficha).map((s) => [s.id, s.ficha])
  const pontes = plan.cenas.filter((s) => s.ponte).map((s) => [s.id, s.ponte])

  return {
    estilo,
    formato,
    textos,
    ...(ritmos.length && { ritmos: Object.fromEntries(ritmos) }),
    ...(fichas.length && { fichas: Object.fromEntries(fichas) }),
    ...(pontes.length && { pontes: Object.fromEntries(pontes) }),
  }
}

// Keep levels in the local archive only. Never send audio or filenames to chat.
export function launchArchive(plan: Production) {
  const volumes = Object.fromEntries(plan.faixas.map((c) => [c.id, c.ganho]))
  const data = { ...compactLaunch(plan), volumes }

  if (plan.estilo === 'samba') sambaPlan(data)
  else launchPlan(data)

  return data
}

// A serialized edit can take up a whole chat screen. Collapse only exact drafts
// produced by this editor. Keep the sender's additions above the project details.
export function launchDraft(text: string) {
  if (text.length > 8000 || (!text.includes('"lancamento"') && !text.includes('"samba"'))) return
  const [header, ...rest] = text.split('\n')
  const match = /^\/(editar|producao|voz|trilha|efeito|filmar) (\{.+\})$/u.exec(header)

  if (!match) return
  try {
    const { mode, cena, ativo, projeto } = JSON.parse(match[2])
    const plan = projeto?.estilo === 'samba' ? sambaPlan(projeto) : launchPlan(projeto)

    if (
      mode !== 'preview-only' ||
      !plan.cenas.some((s) => s.id === cena) ||
      (ativo !== undefined && !plan.ativos.some((c) => c.id === ativo && c.tipo !== 'motion'))
    )
      return
    if (JSON.stringify({ mode, cena, ativo, projeto: compactLaunch(plan) }) !== match[2]) return

    return { header, command: '/' + match[1], description: rest.join('\n').trim(), plan }
  } catch {
    return
  }
}
