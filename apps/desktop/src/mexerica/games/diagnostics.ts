import { isGame } from './project.ts'
import { createGame } from './simulation.js'

import type { Game } from './project.ts'

type Finding = { level: number; idle: boolean; oneDirection: boolean; magnet: boolean }
const directions = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
]

// Start each level with full lives and its original index. Each slice advances at most 120 physics ticks.
function* wins(game: Game, level: number, x = 0, y = 0, power = false) {
  const { state, activate, step } = createGame(game, level)

  state.phase = 'playing'
  if (power) activate()
  for (let s = 0; s < game.levels[level].seconds && state.phase === 'playing'; s++) {
    for (let frame = 0; frame < 60 && state.phase === 'playing'; frame++) step(1 / 60, { x, y })
    yield
  }

  return state.event === 'complete'
}

function* trials(game: Game): Generator<Finding | undefined> {
  if (!isGame(game)) return
  for (const [index, level] of game.levels.entries()) {
    const idle = yield* wins(game, index)
    const magnet = level.power === 'magnet' && !idle && (yield* wins(game, index, 0, 0, true))
    let oneDirection = false

    for (const [x, y] of directions) {
      if (yield* wins(game, index, x, y)) {
        oneDirection = true
        break
      }
    }
    if (idle || oneDirection || magnet) yield { level: index + 1, idle, oneDirection, magnet }
  }
}

export function inspectGame(game: Game): Finding[] {
  const result: Finding[] = []

  for (const finding of trials(game)) if (finding) result.push(finding)

  return result
}

// Keep the editor responsive even for eight long, enemy-heavy levels.
export async function inspectGameAsync(game: Game, signal?: AbortSignal): Promise<Finding[]> {
  const result: Finding[] = []
  let deadline = performance.now() + 6

  for (const finding of trials(game)) {
    if (signal?.aborted) return []
    if (finding) result.push(finding)
    if (performance.now() >= deadline) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      if (signal?.aborted) return []
      deadline = performance.now() + 6
    }
  }

  return result
}
