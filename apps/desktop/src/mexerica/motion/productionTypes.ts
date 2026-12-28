import type { ShotBoard } from './shotBoard.ts'
import type { Brand } from './book.ts'
import type { LaunchEvent } from './launch.ts'
import type { SoundCue } from './media/mix.ts'

export type MediaKind = 'imagem' | 'video' | 'broll' | 'voz' | 'musica' | 'efeito'
export type Asset = {
  id: string
  tipo: MediaKind | 'motion' | 'animacao' | 'tipografia'
  descricao: string
  modelo?: string
  duracao?: number
  custo?: { unidade: string; valor: number }
  modo: string
}
export type Shot = {
  id: string
  objetivo: string
  inicio: number
  fim: number
  visual: string
  texto: string
  fala: string
  ativos: string[]
  valor?: number
  midia?: string
  prova?: string
  ficha?: ShotBoard
  transicao?: string
  /** Onset per visible word in seconds from the start of the scene. */
  ritmo?: number[]
  ponte?: 'palavra' | 'forma'
  corte: number
}
export type Production = {
  objetivo: string
  direcao: string
  segundos: number
  formato: '9:16' | '16:9'
  evento?: LaunchEvent
  cenas: Shot[]
  ativos: Asset[]
  faixas: SoundCue[]
  marca?: Brand
  publico?: string
  acao?: string
  estilo?: 'samba' | 'encaixe' | 'lancamento' | 'pulso' | 'tipografia' | 'dados' | 'loop'
}
export type Project = { plan: Production; files: ReadonlyMap<string, Blob> }
