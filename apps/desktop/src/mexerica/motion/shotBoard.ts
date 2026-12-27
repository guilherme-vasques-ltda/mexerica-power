import { frameAt } from './phrasing.ts'
import type { Shot } from './productionTypes.ts'

export type ShotBoard = {
  entrada?: string
  contato?: string
  saida?: string
  motivo?: string
  quadroContato?: number
  foco?: [number, number, number]
  camera?: 'fixa' | 'movel'
  mascara?: { inicio: number; fim: number; lado: 'esquerda' | 'direita' }
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid shot direction')
}

function record(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value))
  check(Object.keys(value).length && Object.keys(value).every((k) => keys.includes(k)))
}

// All frame indices are relative to the first frame *inside* the shot.
export function readBoard(
  data: unknown,
  start: number,
  end: number,
  samba = false,
): ShotBoard | undefined {
  if (data === undefined) return
  const fields = ['entrada', 'contato', 'saida', 'motivo'] as const

  record(data, [...fields, 'foco', 'camera', 'quadroContato', 'mascara'])
  const board: ShotBoard = {}
  const count = frameAt(end) - frameAt(start)

  function frame(n: unknown): asserts n is number {
    check(typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < count)
  }
  for (const key of fields) {
    const text = data[key]

    if (text === undefined) continue
    check(typeof text === 'string' && text.trim() && text.length <= 160 && !/[\p{Cc}`]/u.test(text))
    board[key] = text.trim()
  }
  const { quadroContato, foco, camera, mascara } = data

  if (quadroContato !== undefined) {
    frame(quadroContato)
    board.quadroContato = quadroContato
  }
  if (foco !== undefined) {
    check(
      Array.isArray(foco) &&
        foco.length === 3 &&
        foco.every((v) => typeof v === 'number' && v >= 0 && v <= 1) &&
        foco[2] > 0,
    )
    board.foco = [foco[0], foco[1], foco[2]]
  }
  if (camera !== undefined) {
    check(camera === 'fixa' || camera === 'movel')
    board.camera = camera
  }
  if (mascara !== undefined) {
    check(!samba)
    record(mascara, ['inicio', 'fim', 'lado'])
    const { inicio, fim, lado } = mascara

    frame(inicio)
    frame(fim)
    check(inicio < fim && (lado === 'esquerda' || lado === 'direita'))
    board.mascara = { inicio, fim, lado }
  }

  return board
}

export function poses(shot: Shot) {
  const first = Math.max(0, frameAt(shot.inicio))
  const last = frameAt(shot.fim) - 1
  const touch = shot.ficha?.quadroContato

  return [first, touch === undefined ? Math.floor((first + last) / 2) : first + touch, last]
}

export function revealFraction(shot: Shot, time: number) {
  const mask = shot.ficha?.mascara

  if (!mask) return 1
  const frame = Math.floor(time * 30 + 1e-7) - frameAt(shot.inicio)

  return Math.min(1, Math.max(0, (frame - mask.inicio) / (mask.fim - mask.inicio)))
}
