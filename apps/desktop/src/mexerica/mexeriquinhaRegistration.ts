import type { MexeriquinhaFrame } from './mexeriquinhas.ts'

const horizontalRegistration: Partial<Record<string, readonly [number, number]>> = {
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

/** Horizontal registration against `livre-1`, in pixels of the 256px master canvas. */
export function mexeriquinhaFrameShift(art: string, frame: MexeriquinhaFrame): number {
  const registration = horizontalRegistration[art]

  if (!registration) return 0

  switch (frame) {
    case 'livre-2':
    case 'trabalhando-2':
    case 'dormindo-1':
      return registration[0] / 256
    case 'piscar':
    case 'dormindo-2':
    case 'precisa-resposta':
      return registration[1] / 256
    default:
      return 0
  }
}
