import type { Game, Level } from './project'

type Position = { x: number; y: number }
type Body = Position & { vx: number; vy: number }

export function createGame(
  game: Game,
  start?: number,
): {
  state: {
    phase: 'ready' | 'playing' | 'paused' | 'win' | 'lose'
    event?: 'gem' | 'hit' | 'complete' | null
    index: number
    level: Level
    lives: number
    home: Position
    player: Body
    gems: Position[]
    enemies: (Body & { angle: number })[]
    hits: number
    powers: number
    moved: boolean
    patrolTime: number
    shield: number
    cooldown: number
    cargo: boolean
    score: number
    elapsed: number
  }
  step: (seconds: number, input?: Position | { target: Position }) => void
  activate: () => void
}
