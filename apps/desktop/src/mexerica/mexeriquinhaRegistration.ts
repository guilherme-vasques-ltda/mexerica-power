import type { MexeriquinhaFrame } from './mexeriquinhas.ts'
import type { CSSProperties } from 'react'

const HORIZONTAL_REGISTRATION: Partial<Record<string, readonly [number, number]>> = {
  assistente: [16, 32],
  base: [11, 23],
  ceo: [16, 16],
  chefe: [12, 25],
  chiperica: [16, 32],
  colheitor: [16, 32],
  compras: [1, 2],
  designer: [16, 32],
  financeiro: [16, 32],
  hacker: [16, 16],
  holofruta: [3, 6],
  marketing: [10, 18],
  pesquisa: [9, 17],
  rh: [7, 12],
  suporte: [16, 32],
  tesourango: [11, 22],
  vendas: [15, 14],
}

const REGISTRATION_SLOT: Partial<Record<MexeriquinhaFrame, 0 | 1>> = {
  'livre-2': 0,
  'trabalhando-2': 0,
  'dormindo-1': 0,
  piscar: 1,
  'dormindo-2': 1,
  'precisa-resposta': 1,
}

/** Horizontal registration against `livre-1`, in pixels of the 256px master canvas. */
export function mexeriquinhaFrameStyle(
  art: string,
  frame: MexeriquinhaFrame,
  style?: CSSProperties,
): CSSProperties | undefined {
  const slot = REGISTRATION_SLOT[frame]

  if (slot === undefined) return style
  const offset = HORIZONTAL_REGISTRATION[art]?.[slot]

  if (!offset) return style
  const translation = `translateX(${String((offset / 256) * 100)}%)`
  const transform = style?.transform

  return {
    ...style,
    transform: transform && transform !== 'none' ? `${transform} ${translation}` : translation,
  }
}
