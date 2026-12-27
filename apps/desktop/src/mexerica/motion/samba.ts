import { readBoard } from './shotBoard.ts'
import { direction } from './phrasing.ts'
import { sambaCopy } from './sambaCopy.ts'

import type { Production } from './productionTypes.ts'

// The film is cut at 24 fps. Keep every clip offset on the same frame grid.
const clips = [
  [0, 'O telefonema'],
  [5.5, 'A lata'],
  [9.875, 'O ritmo da oficina'],
  [11.625, 'A estamparia'],
  [15.375, 'A contagem'],
  [18.5, 'As caixas'],
  [22.625, 'A entrega'],
  [26.5, 'A assinatura'],
] as const
const scenes = [
  [0, 'O pedido', 'Oi! Dá pra fazer'],
  [1, 'Trezentas camisetas', 'trezentas camisetas pra hoje?'],
  [2.875, 'Pra que horas?', 'Pra que horas?'],
  [3.875, 'O prazo de entrega', 'Às seis!'],
  [4.75, 'Fechado', 'Fechado!'],
  [5.5, 'Abertura da lata', ''],
  [6, 'Chegou SAMBA', 'Chegou SAMBA! O energético de quem toca o próprio negócio.'],
  [9.875, 'Na bancada', 'Aqui,'],
  [10.5, 'O dia tem ritmo', 'o dia tem ritmo.'],
  [11.625, 'Acertar a cor', 'A gente acerta a cor,'],
  [13, 'Puxar a tinta', 'puxa a tinta,'],
  [14, 'Conferir a estampa', 'confere a estampa.'],
  [15.375, 'Contagem', 'Uma, dez, cem…'],
  [17.375, 'Meta', 'Trezentas!'],
  [18.5, 'Cinco e meia', 'Cinco e meia.'],
  [19.5, 'Retorno', 'O cliente liga de novo.'],
  [21, 'A ligação', 'E aí, vai dar tempo?'],
  [22.625, 'A porta', 'Abre a porta!'],
  [24, 'A entrega', 'Já chegou?!'],
  [25.125, 'Foco', 'Foco no que importa.'],
  [26.5, 'Assinatura', 'SAMBA. Seu negócio, seu ritmo.'],
] as const
const audio = ['voz', 'musica', 'efeito'] as const
const sceneId = (i: number) => 'plano' + String(i + 1).padStart(2, '0')
const clipId = (i: number) => 'video' + String(i).padStart(2, '0')

function fields(value: unknown, allowed: readonly string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((name) => !allowed.includes(name))
  )
    throw new Error('Invalid SAMBA fields')

  return value as Record<string, unknown>
}

// The Bot can revise titles and their cues. Shot boundaries and clips belong to the editor.
export function sambaPlan(input: unknown = { estilo: 'samba' }): Production {
  const {
    estilo,
    formato = '9:16',
    textos = {},
    volumes = {},
    ritmos = {},
    pontes = {},
    fichas = {},
  } = fields(input, ['estilo', 'formato', 'textos', 'volumes', 'ritmos', 'pontes', 'fichas'])

  if (estilo !== 'samba' || formato !== '9:16') throw new Error('Invalid SAMBA format')
  const keys = scenes.map((_, i) => sceneId(i))
  const copy = fields(textos, keys)
  const times = fields(ritmos, keys)
  const boards = fields(fichas, keys)
  const bridges = fields(pontes, keys)
  const mix = fields(volumes, audio)
  const cenas = scenes.map(([inicio, objetivo, fala], i) => {
    const id = sceneId(i)
    const texto = Object.hasOwn(copy, id) ? copy[id] : sambaCopy[i]

    if (typeof texto !== 'string' || texto.length > 50 || /[\p{Cc}`]/u.test(texto))
      throw new Error('Invalid SAMBA caption')
    const parts = texto.split('|')

    if (
      parts.length > sambaCopy[i].split('|').length ||
      parts.map((s) => s.trim()).join(' | ').length > 50
    )
      throw new Error('Invalid SAMBA beats')
    const clip = clips.findLastIndex(([at]) => inicio >= at)
    const midia = clipId(clip)

    const fim = scenes[i + 1]?.[0] ?? 30

    return {
      ...direction({ texto, inicio, fim }, times[id], bridges[id], i === scenes.length - 1),
      ficha: readBoard(boards[id], inicio, fim, true),
      id,
      inicio,
      fim,
      objetivo,
      fala,
      texto: parts.map((s) => s.trim()).join(' | '),
      visual: clips[clip][1],
      midia,
      ativos: [midia],
      corte: inicio - clips[clip][0],
    }
  })

  return {
    estilo,
    formato,
    segundos: 30,
    cenas,
    objetivo: 'SAMBA · Seu negócio, seu ritmo.',
    direcao:
      'Uma empresária tem até as seis para estampar 300 camisetas. A batida acompanha a produção até a porta do cliente.',
    ativos: [
      ...clips.map(([inicio, descricao], i) => ({
        id: clipId(i),
        tipo: 'video' as const,
        modo: 'local',
        descricao,
        duracao: (clips[i + 1]?.[0] ?? 30) - inicio,
      })),
      ...audio.map((tipo) => ({ id: tipo, tipo, modo: 'local', descricao: '', duracao: 30 })),
    ],
    faixas: audio.map((id) => {
      const ganho = Object.hasOwn(mix, id) ? mix[id] : 1

      if (typeof ganho !== 'number' || !Number.isFinite(ganho) || ganho < 0 || ganho > 1)
        throw new Error('Invalid SAMBA gain')

      return { id, inicio: 0, duracao: 30, corte: 0, ganho, ataque: 0, cauda: 0 }
    }),
  }
}
