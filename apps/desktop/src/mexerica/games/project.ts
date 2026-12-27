import type { AgentPersistedMessage } from '../../api/agent-types'

export type Level = {
  goal: 'collect' | 'survive' | 'deliver'
  target: number
  seconds: number
  enemies: number
  ai: 'hunt' | 'bounce' | 'patrol'
  gravity: number
  wrap: boolean
  power?: 'shield' | 'magnet' | 'freeze'
}
export type Game = {
  version: 1
  title: string
  theme: 'reef' | 'orbit' | 'grove'
  speed: number
  lives: number
  levels: Level[]
}

export type Labels = Record<
  | 'play'
  | 'pause'
  | 'resume'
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
  | 'freeze',
  string
>
type Patch = Partial<Pick<Game, 'title' | 'theme' | 'speed' | 'lives'>>
export type Proposal = Game | Patch | { level: number; changes: Partial<Level> }

function integer(low: number, high: number) {
  return (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= low && v <= high
}
function oneOf(...choices: string[]) {
  return (v: unknown) => typeof v === 'string' && choices.includes(v)
}
function record(v: unknown): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.getPrototypeOf(v) === Object.prototype
  )
}
function fields(v: unknown, checks: Record<string, (x: unknown) => boolean>, partial = false) {
  if (!record(v)) return false
  const keys = Object.keys(v)

  return (
    keys.length > 0 &&
    (partial || keys.length === Object.keys(checks).length) &&
    keys.every((k) => Object.hasOwn(checks, k) && checks[k](v[k]))
  )
}
const rules = {
  goal: oneOf('collect', 'survive', 'deliver'),
  target: integer(1, 12),
  seconds: integer(10, 120),
  enemies: integer(0, 10),
  ai: oneOf('hunt', 'bounce', 'patrol'),
  gravity: integer(-3, 3),
  wrap: (v: unknown) => typeof v === 'boolean',
}
const powers = { ...rules, power: oneOf('magnet', 'shield', 'freeze') }
const header = {
  title: (v: unknown) =>
    typeof v === 'string' &&
    !!v.trim() &&
    v === v.trim() &&
    Array.from(v).length <= 60 &&
    Array.from(v).every((c) => c.charCodeAt(0) >= 32),
  theme: oneOf('reef', 'orbit', 'grove'),
  speed: integer(1, 5),
  lives: integer(1, 9),
}

export function isGame(v: unknown): v is Game {
  return fields(v, {
    ...header,
    version: (x) => x === 1,
    levels: (x) =>
      Array.isArray(x) &&
      x.length > 0 &&
      x.length <= 8 &&
      x.every(
        (level) =>
          (fields(level, rules) || fields(level, powers)) &&
          !(level.goal === 'survive' && level.power === 'magnet') &&
          !(level.power === 'freeze' && level.enemies === 0),
      ),
  })
}

export function parseProposal(source: string): Proposal | null {
  if (source.length > 8192) return null
  try {
    const value: unknown = JSON.parse(source)

    if (isGame(value)) return value
    if (
      fields(value, header, true) ||
      fields(value, { level: integer(1, 8), changes: (x) => fields(x, powers, true) })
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

export function gameOffer(message: AgentPersistedMessage, bot: string, text: string) {
  const sender = message.metadata?.sender

  if (sender?.type !== 'agent' || sender.id !== bot || message.stoppedByUser || text.length > 32000)
    return null
  const block =
    /(?:^|\n)```mexerica-games[ \t]*\r?\n([^\x60]{1,8192})\r?\n```[ \t]*(?:\r?\n|$)/u.exec(text)
  const proposal = block && parseProposal(block[1])

  return proposal && { proposal, block: block[0] }
}
