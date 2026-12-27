import type { AgentPersistedMessage } from '../../api/agent-types'

type Point = [number, number]
export type Level = {
  goal: 'collect' | 'survive' | 'deliver'
  target: number
  seconds: number
  enemies: number
  ai: 'hunt' | 'bounce' | 'patrol'
  gravity: number
  wrap: boolean
  power?: 'shield' | 'magnet' | 'freeze'
  item?: 'key' | 'battery' | 'flare'
  beat?: string
  home?: Point
  points?: Point[]
}
export type Game = {
  version: 1
  title: string
  theme: 'reef' | 'orbit' | 'grove'
  speed: number
  lives: number
  levels: Level[]
  controls?: 'arrows' | 'wasd' | 'drag'
  layout?: 'fixed'
  story?: { hero: string; opening: string; ending: string }
}

export type Labels = Record<
  | 'play'
  | 'pause'
  | 'resume'
  | 'retry'
  | 'restart'
  | 'sound'
  | 'win'
  | 'lose'
  | 'collect'
  | 'survive'
  | 'deliver'
  | 'level'
  | 'controls'
  | 'shield'
  | 'magnet'
  | 'freeze'
  | 'arrows'
  | 'wasd'
  | 'drag'
  | 'deliverHome'
  | 'timeout'
  | 'noLives'
  | 'next',
  string
>
type Patch = Partial<Omit<Game, 'version' | 'levels'>>
export type Proposal = Game | Patch | { level: number; changes: Partial<Level> }

function integer(low: number, high: number) {
  return (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= low && v <= high
}
function oneOf(...choices: string[]) {
  return (v: unknown) => typeof v === 'string' && choices.includes(v)
}
function copy(limit: number) {
  return (v: unknown) =>
    typeof v === 'string' &&
    !!v.trim() &&
    v === v.trim() &&
    Array.from(v).length <= limit &&
    Array.from(v).every((c) => c.charCodeAt(0) >= 32)
}
function record(v: unknown): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.getPrototypeOf(v) === Object.prototype
  )
}
type Checks = Record<string, (x: unknown) => boolean>
function fields(v: unknown, required: Checks, optional: Checks = {}, partial = false) {
  if (!record(v)) return false
  const keys = Object.keys(v)
  const checks = { ...required, ...optional }

  return (
    keys.length > 0 &&
    (partial || Object.keys(required).every((k) => Object.hasOwn(v, k))) &&
    keys.every((k) => Object.hasOwn(checks, k) && checks[k](v[k]))
  )
}
const point = (v: unknown): v is Point =>
  Array.isArray(v) && v.length === 2 && integer(46, 674)(v[0]) && integer(100, 490)(v[1])
const rules = {
  goal: oneOf('collect', 'survive', 'deliver'),
  target: integer(1, 12),
  seconds: integer(10, 120),
  enemies: integer(0, 10),
  ai: oneOf('hunt', 'bounce', 'patrol'),
  gravity: integer(-3, 3),
  wrap: (v: unknown) => typeof v === 'boolean',
}
const extra = {
  power: oneOf('magnet', 'shield', 'freeze'),
  item: oneOf('key', 'battery', 'flare'),
  beat: copy(140),
  home: point,
  points: (v: unknown) => Array.isArray(v) && v.length > 0 && v.length <= 12 && v.every(point),
}
const header = {
  title: copy(60),
  theme: oneOf('reef', 'orbit', 'grove'),
  speed: integer(1, 5),
  lives: integer(1, 9),
}
const direction = {
  controls: oneOf('arrows', 'wasd', 'drag'),
  layout: oneOf('fixed'),
  story: (v: unknown) => fields(v, { hero: copy(48), opening: copy(180), ending: copy(180) }),
}

function validLevel(input: unknown) {
  if (!fields(input, rules, extra)) return false
  const level = input as Level

  if (level.power === 'freeze' && !level.enemies) return false
  if (level.goal === 'survive') return !level.item && !level.points && level.power !== 'magnet'
  if (!level.points) return !level.home
  const [x, y] = level.home ?? [360, 296]

  return (
    level.points.length === level.target &&
    level.points.every(
      ([a, b], i, all) =>
        Math.hypot(a - x, b - y) >= 70 &&
        all.slice(0, i).every(([u, v]) => Math.hypot(a - u, b - v) >= 60),
    )
  )
}
export function isGame(v: unknown): v is Game {
  return fields(
    v,
    {
      ...header,
      version: (x) => x === 1,
      levels: (x) => Array.isArray(x) && x.length > 0 && x.length <= 8 && x.every(validLevel),
    },
    direction,
  )
}

export function parseProposal(source: string): Proposal | null {
  if (source.length > 32768) return null
  try {
    const value: unknown = JSON.parse(source)

    if (isGame(value)) return value
    if (source.length > 8192) return null
    if (
      fields(value, header, direction, true) ||
      fields(value, { level: integer(1, 8), changes: (x) => fields(x, rules, extra, true) })
    )
      return value as Proposal
  } catch {
    // Incomplete chat messages are left as plain text.
  }

  return null
}

export function revise(base: Game | undefined, proposal: Proposal): Game | null {
  if ('version' in proposal) return proposal
  if (!base) return null
  if (!('level' in proposal)) return { ...base, ...proposal }
  if (proposal.level > base.levels.length) return null
  const next = {
    ...base,
    levels: base.levels.map((level, i) =>
      i + 1 === proposal.level ? { ...level, ...proposal.changes } : level,
    ),
  }

  return isGame(next) ? next : null
}

export function gameBlock(message: AgentPersistedMessage, bot: string, text: string) {
  const sender = message.metadata?.sender

  if (sender?.type !== 'agent' || sender.id !== bot || message.stoppedByUser || text.length > 40000)
    return null
  const block =
    /(?:^|\n)```(mexerica-games|json)[ \t]*\r?\n([^\x60]{1,32768})\r?\n```[ \t]*(?:\r?\n|$)/iu.exec(
      text,
    )

  if (!block || (block[1].toLowerCase() === 'json' && !/"(levels|changes)"\s*:/u.test(block[2])))
    return null

  return block
}

export function gameOffer(message: AgentPersistedMessage, bot: string, text: string) {
  const block = gameBlock(message, bot, text)

  if (!block || text.split(/^```(?:mexerica-games|json)\s*$/imu).length !== 2) return null
  const proposal = parseProposal(block[2])

  return proposal && { proposal, block: block[0] }
}
