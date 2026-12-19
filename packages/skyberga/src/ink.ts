// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Contract 1.5 screen annotations ("ink"): pure types, limits, line parser, sanitizer and validator.
// Portions of the verb grammar and safety limits are inspired by Freefall (MIT License).
import { id as isId, literal, type Infer } from './schema.ts'

export const INK_LIMITS = Object.freeze({
  maxOpsPerRequest: 8,
  maxKeepAnnotations: 32,
  maxVisibleAnnotations: 48,
  maxTextPerRequest: 2000,
  maxAnswerRequestText: 4000,
  maxLabelChars: 120,
  maxTextChars: 240,
  maxCardChars: 600,
  maxAnswerChars: 4000,
  minStrokePoints: 2,
  maxStrokePoints: 48,
  minInkSteps: 1,
  maxInkSteps: 64,
  minStepNumber: 1,
  maxStepNumber: 99,
  minWidth: 1,
  maxWidth: 24,
  minSpeed: 50,
  maxSpeed: 4000,
  defaultTtlMs: 6000,
  answerTtlMs: 15000,
  maxIdLength: 32,
  maxTargetIdLength: 64,
  maxFrameDimension: 16384,
} as const)

export const INK_VERBS = Object.freeze([
  'box',
  'circle',
  'ellipse',
  'line',
  'arrow',
  'stroke',
  'pen',
  'marker',
  'step',
  'label',
  'text',
  'card',
  'answer',
  'erase',
  'clear',
] as const)
export const isInkVerb = literal(...INK_VERBS)
export type InkVerb = Infer<typeof isInkVerb>

export const INK_COLORS = Object.freeze([
  'orange',
  'red',
  'amber',
  'green',
  'blue',
  'white',
  'black',
] as const)
export type InkNamedColor = (typeof INK_COLORS)[number]

export const INK_ICONS = Object.freeze([
  'arrow.right',
  'arrow.down',
  'arrow.up',
  'arrow.left',
  'checkmark.circle',
  'exclamationmark.triangle',
  'info.circle',
  'magnifyingglass',
  'hand.point.up',
  'cursorarrow.click',
  'sparkles',
  'pencil',
  'star',
  'lock.shield',
] as const)
export const isInkIcon = literal(...INK_ICONS)
export type InkIcon = Infer<typeof isInkIcon>

export const INK_SPEED_PRESETS = Object.freeze({
  slow: 260,
  normal: 750,
  fast: 1800,
} as const)
export type InkSpeedPreset = keyof typeof INK_SPEED_PRESETS

export const INK_ERRORS = Object.freeze([
  'ink_invalid_op',
  'ink_out_of_bounds',
  'ink_too_many_ops',
  'ink_too_much_text',
  'ink_text_too_long',
  'ink_budget',
  'ink_target_not_allowed',
  'ink_secret_request',
  'ink_unavailable',
  'ink_paused',
] as const)
export const isInkErrorCode = literal(...INK_ERRORS)
export type InkErrorCode = Infer<typeof isInkErrorCode>

export type InkPoint = { x: number; y: number }
export type InkFrameSize = { width: number; height: number }

type InkCommon = {
  id?: string
  color?: string
  keep?: boolean
}

export type InkOp =
  | (InkCommon & {
      op: 'box'
      x?: number
      y?: number
      w?: number
      h?: number
      target?: string
      label?: string
      icon?: InkIcon
    })
  | (InkCommon & {
      op: 'circle'
      x?: number
      y?: number
      r?: number
      target?: string
      label?: string
      icon?: InkIcon
    })
  | (InkCommon & {
      op: 'ellipse'
      x?: number
      y?: number
      w?: number
      h?: number
      target?: string
      label?: string
      icon?: InkIcon
    })
  | (InkCommon & {
      op: 'line'
      x1: number
      y1: number
      x2: number
      y2: number
      width?: number
    })
  | (InkCommon & {
      op: 'arrow'
      x1?: number
      y1?: number
      x2?: number
      y2?: number
      from?: InkPoint
      target?: string
      label?: string
      width?: number
      straight?: boolean
    })
  | (InkCommon & {
      op: 'stroke'
      points: InkPoint[]
      width?: number
    })
  | (InkCommon & {
      op: 'pen' | 'marker'
      x: number
      y: number
      steps: InkPoint[]
      width?: number
      speed?: number
    })
  | (InkCommon & {
      op: 'step'
      k: number
      x?: number
      y?: number
      target?: string
      label?: string
      icon?: InkIcon
    })
  | (InkCommon & {
      op: 'label'
      x?: number
      y?: number
      target?: string
      text: string
      icon?: InkIcon
    })
  | (InkCommon & {
      op: 'text'
      x: number
      y: number
      text: string
    })
  | (InkCommon & {
      op: 'card'
      x?: number
      y?: number
      target?: string
      text: string
      icon?: InkIcon
    })
  | (InkCommon & {
      op: 'answer'
      x?: number
      y?: number
      target?: string
      text: string
    })
  | {
      op: 'erase'
      id?: string
      x?: number
      y?: number
      w?: number
      h?: number
    }
  | { op: 'clear' }

export type InkRequestInput = {
  frameId?: string
  frameSize?: InkFrameSize
  windowId?: number
  ops?: unknown[]
  lines?: string[]
}

export type NormalizedInkRequest = {
  frameId?: string
  frameSize?: InkFrameSize
  windowId?: number
  ops: InkOp[]
}

export type InkValidationResult =
  { ok: true; request: NormalizedInkRequest } | { ok: false; error: InkErrorCode; detail: string }

export type InkBudgetState = {
  keepCount: number
  visibleCount: number
}

const INK_ID_PATTERN = /^[a-z0-9-]{1,32}$/
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/
const TARGET_PATTERN = /^#[a-zA-Z0-9._:-]{1,63}$/

const SECRET_REQUEST_PATTERNS: readonly RegExp[] = [
  /\b(?:digite|informe|insira|escreva|coloque|passe|envie)\b[^.\n]{0,40}\b(?:sua\s+)?(?:senha|pin|cvv|c[oó]digo\s+(?:do\s+banco|de\s+verifica[cç][aã]o|sms|2fa|mfa|de\s+seguran[cç]a)|token\s+de\s+acesso|chave\s+(?:privada|secreta|api)|frase\s+semente)\b/i,
  /\b(?:enter|type|input|provide|give|share|paste)\b[^.\n]{0,40}\b(?:your\s+)?(?:password|passcode|pin|cvv|bank\s+code|verification\s+code|2fa\s+code|mfa\s+code|otp|secret\s+key|private\s+key|api\s+key|seed\s+phrase)\b/i,
  /\b(?:qual\s+[eé]\s+a\s+sua\s+senha|what\s+is\s+your\s+password)\b/i,
]

export function isInkId(value: unknown): value is string {
  return typeof value === 'string' && INK_ID_PATTERN.test(value)
}

export function isInkColor(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    ((INK_COLORS as readonly string[]).includes(value) || HEX_COLOR_PATTERN.test(value))
  )
}

export function isInkTargetRef(value: unknown): value is string {
  return typeof value === 'string' && TARGET_PATTERN.test(value)
}

export function containsSecretRequest(text: string): boolean {
  return SECRET_REQUEST_PATTERNS.some((pattern) => pattern.test(text))
}

/** Strips HTML, images and clickable links while preserving plain labels (and safe markdown for answer). */
export function sanitizeInkText(raw: string, multiline: boolean): string {
  let out = raw.replace(/\r\n?/g, '\n')

  // Drop markup and any remaining delimiters; ink is never interpreted as HTML.
  out = out.replace(/<(?:!--[\s\S]*?-->|\/?[a-zA-Z][^<>]*>)?|>/gu, '')
  // Markdown images become alt text only (never load external images).
  out = out.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  // Markdown links become their visible label only (nothing clickable).
  out = out.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  // Remove raw URLs / dangerous schemes.
  out = out.replace(/\b(?:https?|file|javascript|data|vbscript):[^\s)>'"]+/gi, '')
  // Strip ASCII control characters except newline when multiline is allowed.
  out = Array.from(out)
    .filter((ch) => {
      const code = ch.charCodeAt(0)

      if (code === 10) return multiline
      if (code === 9) return true
      return code >= 32 && code !== 127
    })
    .join('')

  if (!multiline) out = out.replace(/\s+/g, ' ')

  return out.trim()
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)

  return proto === Object.prototype || proto === null
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function inBoundsPoint(x: number, y: number, frame: InkFrameSize): boolean {
  return x >= 0 && y >= 0 && x <= frame.width && y <= frame.height
}

function inBoundsRect(x: number, y: number, w: number, h: number, frame: InkFrameSize): boolean {
  return w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= frame.width && y + h <= frame.height
}

function parseSpeed(raw: unknown): number | null {
  if (raw === undefined) return INK_SPEED_PRESETS.normal
  if (typeof raw === 'string' && Object.hasOwn(INK_SPEED_PRESETS, raw)) {
    return INK_SPEED_PRESETS[raw as InkSpeedPreset]
  }
  if (isFiniteNum(raw) && raw >= INK_LIMITS.minSpeed && raw <= INK_LIMITS.maxSpeed) {
    return raw
  }

  return null
}

function parseWidth(raw: unknown): number | undefined | null {
  if (raw === undefined) return undefined
  if (isFiniteNum(raw) && raw >= INK_LIMITS.minWidth && raw <= INK_LIMITS.maxWidth) return raw
  return null
}

function tokenizeLine(line: string): string[] | null {
  const tokens: string[] = []
  let i = 0

  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i]!)) i++
    if (i >= line.length) break
    const ch = line[i]!

    if (ch === '"' || ch === "'") {
      const quote = ch
      let text = ''

      i++
      let closed = false

      while (i < line.length) {
        const cur = line[i]!

        if (cur === '\\' && i + 1 < line.length) {
          const next = line[i + 1]!

          text += next === 'n' ? '\n' : next
          i += 2
          continue
        }
        if (cur === quote) {
          closed = true
          i++
          break
        }
        text += cur
        i++
      }
      if (!closed) return null
      tokens.push(`__STR__:${text}`)
    } else {
      let end = i

      while (end < line.length && !/\s/.test(line[end]!)) end++
      tokens.push(line.slice(i, end))
      i = end
    }
  }

  return tokens
}

function isQuotedToken(token: string): boolean {
  return token.startsWith('__STR__:')
}

function unquoteToken(token: string): string {
  return token.slice('__STR__:'.length)
}

function parseNumToken(token: string | undefined): number | null {
  if (!token || isQuotedToken(token) || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(token)) return null
  const n = Number(token)

  return Number.isFinite(n) ? n : null
}

function parsePairToken(token: string | undefined): InkPoint | null {
  if (!token || isQuotedToken(token)) return null
  const parts = token.split(',')

  if (parts.length !== 2) return null
  const x = parseNumToken(parts[0])
  const y = parseNumToken(parts[1])

  return x !== null && y !== null ? { x, y } : null
}

/** Parses short batch line syntax into raw InkOp objects for unified validation. */
export function parseInkLines(
  lines: readonly string[],
): { ok: true; ops: Record<string, unknown>[] } | { ok: false; detail: string } {
  const ops: Record<string, unknown>[] = []

  for (const rawLine of lines) {
    if (typeof rawLine !== 'string') return { ok: false, detail: 'Line must be a string' }
    const trimmed = rawLine.trim()

    if (!trimmed) continue
    const tokens = tokenizeLine(trimmed)

    if (!tokens || tokens.length === 0) return { ok: false, detail: 'Unclosed quote or empty line' }
    const verb = tokens[0]!

    if (isQuotedToken(verb) || !isInkVerb(verb)) {
      return { ok: false, detail: `Unknown ink verb: ${verb}` }
    }

    const pos: string[] = []
    const kv: Record<string, unknown> = {}

    for (const token of tokens.slice(1)) {
      if (isQuotedToken(token)) {
        pos.push(token)
        continue
      }
      if (token === 'keep') {
        kv.keep = true
        continue
      }
      if (token === 'straight') {
        kv.straight = true
        continue
      }
      const eq = token.indexOf('=')

      if (eq > 0) {
        const key = token.slice(0, eq)
        const val = token.slice(eq + 1)

        if (key === 'id' || key === 'color' || key === 'icon') kv[key] = val
        else if (key === 'width') kv.width = parseNumToken(val) ?? val
        else if (key === 'speed') kv.speed = parseNumToken(val) ?? val
        else if (key === 'keep' || key === 'straight') {
          if (val === 'true') kv[key] = true
          else if (val === 'false') kv[key] = false
          else return { ok: false, detail: `Invalid boolean option ${key}` }
        } else return { ok: false, detail: `Unknown option ${key}` }
        continue
      }
      pos.push(token)
    }

    const op: Record<string, unknown> = { op: verb, ...kv }
    const first = pos[0]

    if (verb === 'clear') {
      if (pos.length !== 0 || Object.keys(kv).length !== 0) {
        return { ok: false, detail: 'clear accepts no arguments' }
      }
    } else if (verb === 'erase') {
      if (pos.length === 1 && first && first.startsWith('@')) {
        op.id = first.slice(1)
      } else if (pos.length === 4) {
        const [x, y, w, h] = pos.map(parseNumToken)

        if (x === null || y === null || w === null || h === null) {
          return { ok: false, detail: 'erase rectangle needs 4 numbers' }
        }
        Object.assign(op, { x, y, w, h })
      } else {
        return { ok: false, detail: 'erase expects @id or x y w h' }
      }
    } else if (verb === 'box' || verb === 'ellipse') {
      if (first && isInkTargetRef(first)) {
        op.target = first
        if (pos[1] && isQuotedToken(pos[1])) op.label = unquoteToken(pos[1])
        else if (pos.length > 1) return { ok: false, detail: `${verb} has unexpected arguments` }
      } else if (pos.length >= 4 && pos.length <= 5) {
        const [x, y, w, h] = pos.slice(0, 4).map(parseNumToken)

        if (x === null || y === null || w === null || h === null) {
          return { ok: false, detail: `${verb} needs x y w h` }
        }
        Object.assign(op, { x, y, w, h })
        if (pos[4]) {
          if (!isQuotedToken(pos[4])) return { ok: false, detail: `${verb} label must be quoted` }
          op.label = unquoteToken(pos[4])
        }
      } else {
        return { ok: false, detail: `${verb} expects target or x y w h` }
      }
    } else if (verb === 'circle') {
      if (first && isInkTargetRef(first)) {
        op.target = first
        if (pos[1] && isQuotedToken(pos[1])) op.label = unquoteToken(pos[1])
        else if (pos.length > 1) return { ok: false, detail: 'circle has unexpected arguments' }
      } else if (pos.length >= 3 && pos.length <= 4) {
        const [x, y, r] = pos.slice(0, 3).map(parseNumToken)

        if (x === null || y === null || r === null)
          return { ok: false, detail: 'circle needs x y r' }
        Object.assign(op, { x, y, r })
        if (pos[3]) {
          if (!isQuotedToken(pos[3])) return { ok: false, detail: 'circle label must be quoted' }
          op.label = unquoteToken(pos[3])
        }
      } else {
        return { ok: false, detail: 'circle expects target or x y r' }
      }
    } else if (verb === 'line') {
      if (pos.length !== 4) return { ok: false, detail: 'line needs x1 y1 x2 y2' }
      const [x1, y1, x2, y2] = pos.map(parseNumToken)

      if (x1 === null || y1 === null || x2 === null || y2 === null) {
        return { ok: false, detail: 'line coordinates must be numeric' }
      }
      Object.assign(op, { x1, y1, x2, y2 })
    } else if (verb === 'arrow') {
      if (first && isInkTargetRef(first)) {
        op.target = first
        if (pos[1] && isQuotedToken(pos[1])) op.label = unquoteToken(pos[1])
        else if (pos.length > 1) return { ok: false, detail: 'arrow target has unexpected args' }
      } else if (pos.length >= 3 && pos[2] && isInkTargetRef(pos[2])) {
        const x = parseNumToken(pos[0])
        const y = parseNumToken(pos[1])

        if (x === null || y === null) return { ok: false, detail: 'arrow from must be numeric' }
        op.from = { x, y }
        op.target = pos[2]
        if (pos[3]) {
          if (!isQuotedToken(pos[3])) return { ok: false, detail: 'arrow label must be quoted' }
          op.label = unquoteToken(pos[3])
        }
      } else if (pos.length >= 4 && pos.length <= 5) {
        const [x1, y1, x2, y2] = pos.slice(0, 4).map(parseNumToken)

        if (x1 === null || y1 === null || x2 === null || y2 === null) {
          return { ok: false, detail: 'arrow needs x1 y1 x2 y2' }
        }
        Object.assign(op, { x1, y1, x2, y2 })
        if (pos[4]) {
          if (!isQuotedToken(pos[4])) return { ok: false, detail: 'arrow label must be quoted' }
          op.label = unquoteToken(pos[4])
        }
      } else {
        return { ok: false, detail: 'arrow expects x1 y1 x2 y2 or target' }
      }
    } else if (verb === 'stroke') {
      const points = pos.map(parsePairToken)

      if (points.some((pt) => pt === null)) {
        return { ok: false, detail: 'stroke expects x,y point pairs' }
      }
      op.points = points
    } else if (verb === 'pen' || verb === 'marker') {
      if (pos.length < 3) return { ok: false, detail: `${verb} needs x y and dx,dy steps` }
      const x = parseNumToken(pos[0])
      const y = parseNumToken(pos[1])
      const steps = pos.slice(2).map(parsePairToken)

      if (x === null || y === null || steps.some((pt) => pt === null)) {
        return { ok: false, detail: `${verb} expects numeric origin and dx,dy steps` }
      }
      Object.assign(op, { x, y, steps })
    } else if (verb === 'step') {
      const k = parseNumToken(pos[0])

      if (k === null) return { ok: false, detail: 'step requires numeric k' }
      op.k = k
      if (pos[1] && isInkTargetRef(pos[1])) {
        op.target = pos[1]
        if (pos[2]) {
          if (!isQuotedToken(pos[2])) return { ok: false, detail: 'step label must be quoted' }
          op.label = unquoteToken(pos[2])
        }
      } else if (pos.length >= 3 && pos.length <= 4) {
        const x = parseNumToken(pos[1])
        const y = parseNumToken(pos[2])

        if (x === null || y === null) return { ok: false, detail: 'step expects k x y' }
        Object.assign(op, { x, y })
        if (pos[3]) {
          if (!isQuotedToken(pos[3])) return { ok: false, detail: 'step label must be quoted' }
          op.label = unquoteToken(pos[3])
        }
      } else {
        return { ok: false, detail: 'step expects k target or k x y' }
      }
    } else if (verb === 'label' || verb === 'card' || verb === 'answer') {
      if (first && isInkTargetRef(first) && pos.length === 2 && isQuotedToken(pos[1]!)) {
        op.target = first
        op.text = unquoteToken(pos[1]!)
      } else if (pos.length === 3 && isQuotedToken(pos[2]!)) {
        const x = parseNumToken(pos[0])
        const y = parseNumToken(pos[1])

        if (x === null || y === null) return { ok: false, detail: `${verb} expects x y "text"` }
        Object.assign(op, { x, y, text: unquoteToken(pos[2]!) })
      } else {
        return { ok: false, detail: `${verb} expects target "text" or x y "text"` }
      }
    } else if (verb === 'text') {
      if (pos.length !== 3 || !isQuotedToken(pos[2]!)) {
        return { ok: false, detail: 'text expects x y "text"' }
      }
      const x = parseNumToken(pos[0])
      const y = parseNumToken(pos[1])

      if (x === null || y === null) return { ok: false, detail: 'text expects numeric x y' }
      Object.assign(op, { x, y, text: unquoteToken(pos[2]!) })
    }

    ops.push(op)
  }

  return { ok: true, ops }
}

const ALLOWED_KEYS_BY_VERB: Record<InkVerb, readonly string[]> = {
  box: ['op', 'id', 'color', 'keep', 'icon', 'label', 'target', 'x', 'y', 'w', 'h'],
  circle: ['op', 'id', 'color', 'keep', 'icon', 'label', 'target', 'x', 'y', 'r'],
  ellipse: ['op', 'id', 'color', 'keep', 'icon', 'label', 'target', 'x', 'y', 'w', 'h'],
  line: ['op', 'id', 'color', 'keep', 'width', 'x1', 'y1', 'x2', 'y2'],
  arrow: [
    'op',
    'id',
    'color',
    'keep',
    'width',
    'straight',
    'label',
    'target',
    'from',
    'x1',
    'y1',
    'x2',
    'y2',
  ],
  stroke: ['op', 'id', 'color', 'keep', 'width', 'points'],
  pen: ['op', 'id', 'color', 'keep', 'width', 'speed', 'x', 'y', 'steps'],
  marker: ['op', 'id', 'color', 'keep', 'width', 'speed', 'x', 'y', 'steps'],
  step: ['op', 'id', 'color', 'keep', 'icon', 'label', 'k', 'target', 'x', 'y'],
  label: ['op', 'id', 'color', 'keep', 'icon', 'target', 'x', 'y', 'text'],
  text: ['op', 'id', 'color', 'keep', 'x', 'y', 'text'],
  card: ['op', 'id', 'color', 'keep', 'icon', 'target', 'x', 'y', 'text'],
  answer: ['op', 'id', 'keep', 'target', 'x', 'y', 'text'],
  erase: ['op', 'id', 'x', 'y', 'w', 'h'],
  clear: ['op'],
}

function validateTextField(
  raw: unknown,
  limit: number,
  multiline: boolean,
): { ok: true; text: string } | { ok: false; error: InkErrorCode; detail: string } {
  if (typeof raw !== 'string')
    return { ok: false, error: 'ink_invalid_op', detail: 'Expected text string' }
  if (containsSecretRequest(raw)) {
    return {
      ok: false,
      error: 'ink_secret_request',
      detail: 'Annotation text must not request passwords or verification codes',
    }
  }
  const clean = sanitizeInkText(raw, multiline)

  if (clean.length === 0)
    return { ok: false, error: 'ink_invalid_op', detail: 'Annotation text is empty' }
  if (clean.length > limit) {
    return {
      ok: false,
      error: 'ink_text_too_long',
      detail: `Text exceeds maximum of ${limit} characters`,
    }
  }

  return { ok: true, text: clean }
}

/** Validates and normalizes an InkRequest (`ops` or `lines`). Rejects the entire batch on any violation. */
export function validateInkRequest(raw: unknown): InkValidationResult {
  if (!isPlainRecord(raw)) {
    return { ok: false, error: 'ink_invalid_op', detail: 'Ink request must be an object' }
  }
  const allowedTop = ['frameId', 'frameSize', 'windowId', 'ops', 'lines']

  if (!Reflect.ownKeys(raw).every((k) => typeof k === 'string' && allowedTop.includes(k))) {
    return { ok: false, error: 'ink_invalid_op', detail: 'Unexpected field on ink request' }
  }
  if (Object.hasOwn(raw, 'ops') && Object.hasOwn(raw, 'lines')) {
    return { ok: false, error: 'ink_invalid_op', detail: 'Provide either ops or lines, not both' }
  }

  let frameId: string | undefined

  if (raw.frameId !== undefined) {
    if (!isId(raw.frameId)) return { ok: false, error: 'ink_invalid_op', detail: 'Invalid frameId' }
    frameId = raw.frameId
  }

  let frameSize: InkFrameSize | undefined

  if (raw.frameSize !== undefined) {
    if (
      !isPlainRecord(raw.frameSize) ||
      !Reflect.ownKeys(raw.frameSize).every((k) => k === 'width' || k === 'height') ||
      !isFiniteNum(raw.frameSize.width) ||
      !isFiniteNum(raw.frameSize.height) ||
      raw.frameSize.width <= 0 ||
      raw.frameSize.height <= 0 ||
      raw.frameSize.width > INK_LIMITS.maxFrameDimension ||
      raw.frameSize.height > INK_LIMITS.maxFrameDimension
    ) {
      return { ok: false, error: 'ink_invalid_op', detail: 'Invalid frameSize' }
    }
    frameSize = { width: raw.frameSize.width, height: raw.frameSize.height }
  }

  let windowId: number | undefined

  if (raw.windowId !== undefined) {
    if (
      typeof raw.windowId !== 'number' ||
      !Number.isSafeInteger(raw.windowId) ||
      raw.windowId <= 0
    ) {
      return { ok: false, error: 'ink_invalid_op', detail: 'Invalid windowId' }
    }
    windowId = raw.windowId
  }

  let rawOps: unknown[]

  if (Array.isArray(raw.lines)) {
    const parsed = parseInkLines(raw.lines as string[])

    if (!parsed.ok) return { ok: false, error: 'ink_invalid_op', detail: parsed.detail }
    rawOps = parsed.ops
  } else if (Array.isArray(raw.ops)) {
    rawOps = raw.ops
  } else {
    return { ok: false, error: 'ink_invalid_op', detail: 'Missing ops or lines' }
  }

  if (rawOps.length === 0) {
    return { ok: false, error: 'ink_invalid_op', detail: 'At least one ink operation is required' }
  }
  if (rawOps.length > INK_LIMITS.maxOpsPerRequest) {
    return {
      ok: false,
      error: 'ink_too_many_ops',
      detail: `At most ${INK_LIMITS.maxOpsPerRequest} operations are allowed per request`,
    }
  }

  const normalized: InkOp[] = []
  const seenIds = new Set<string>()
  const seenSteps = new Set<number>()
  let totalText = 0
  let hasAnswer = false
  let needsFrame = false

  const requireFrame = (): InkFrameSize | null => {
    needsFrame = true
    return frameId && frameSize ? frameSize : null
  }

  for (const entry of rawOps) {
    if (!isPlainRecord(entry) || !isInkVerb(entry.op)) {
      return { ok: false, error: 'ink_invalid_op', detail: 'Operation missing valid verb' }
    }
    const verb = entry.op
    const allowed = ALLOWED_KEYS_BY_VERB[verb]

    if (!Reflect.ownKeys(entry).every((k) => typeof k === 'string' && allowed.includes(k))) {
      return { ok: false, error: 'ink_invalid_op', detail: `Unexpected field on ${verb}` }
    }

    const common: InkCommon = {}

    if (verb !== 'clear' && verb !== 'erase') {
      if (entry.id !== undefined) {
        if (!isInkId(entry.id))
          return { ok: false, error: 'ink_invalid_op', detail: 'Invalid ink id' }
        if (seenIds.has(entry.id)) {
          return { ok: false, error: 'ink_invalid_op', detail: `Duplicate ink id: ${entry.id}` }
        }
        seenIds.add(entry.id)
        common.id = entry.id
      }
      if (entry.color !== undefined) {
        if (!isInkColor(entry.color)) {
          return { ok: false, error: 'ink_invalid_op', detail: 'Unsupported ink color' }
        }
        common.color = entry.color
      }
      if (entry.keep !== undefined) {
        if (typeof entry.keep !== 'boolean') {
          return { ok: false, error: 'ink_invalid_op', detail: 'keep must be boolean' }
        }
        common.keep = entry.keep
      }
    }

    const optionalIcon = (): InkIcon | undefined | null => {
      if (entry.icon === undefined) return undefined
      return isInkIcon(entry.icon) ? entry.icon : null
    }
    const optionalLabel = ():
      { ok: true; label?: string } | { ok: false; error: InkErrorCode; detail: string } => {
      if (entry.label === undefined) return { ok: true }
      const checked = validateTextField(entry.label, INK_LIMITS.maxLabelChars, false)

      if (!checked.ok) return checked
      totalText += checked.text.length
      return { ok: true, label: checked.text }
    }

    if (verb === 'clear') {
      normalized.push({ op: 'clear' })
      continue
    }

    if (verb === 'erase') {
      const hasId = entry.id !== undefined
      const hasRect =
        entry.x !== undefined ||
        entry.y !== undefined ||
        entry.w !== undefined ||
        entry.h !== undefined

      if (hasId === hasRect) {
        return { ok: false, error: 'ink_invalid_op', detail: 'erase requires either id or x,y,w,h' }
      }
      if (hasId) {
        if (!isInkId(entry.id))
          return { ok: false, error: 'ink_invalid_op', detail: 'Invalid erase id' }
        normalized.push({ op: 'erase', id: entry.id })
      } else {
        const frame = requireFrame()

        if (!frame)
          return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
        if (
          !isFiniteNum(entry.x) ||
          !isFiniteNum(entry.y) ||
          !isFiniteNum(entry.w) ||
          !isFiniteNum(entry.h)
        ) {
          return { ok: false, error: 'ink_invalid_op', detail: 'Invalid erase rectangle' }
        }
        if (!inBoundsRect(entry.x, entry.y, entry.w, entry.h, frame)) {
          return { ok: false, error: 'ink_out_of_bounds', detail: 'erase rectangle outside frame' }
        }
        normalized.push({ op: 'erase', x: entry.x, y: entry.y, w: entry.w, h: entry.h })
      }
      continue
    }

    if (verb === 'box' || verb === 'ellipse') {
      const icon = optionalIcon()

      if (icon === null) return { ok: false, error: 'ink_invalid_op', detail: 'Unsupported icon' }
      const lbl = optionalLabel()

      if (!lbl.ok) return lbl
      if (entry.target !== undefined) {
        if (
          !isInkTargetRef(entry.target) ||
          entry.x !== undefined ||
          entry.y !== undefined ||
          entry.w !== undefined ||
          entry.h !== undefined
        ) {
          return { ok: false, error: 'ink_invalid_op', detail: `Invalid target on ${verb}` }
        }
        normalized.push({
          op: verb,
          ...common,
          target: entry.target,
          ...(lbl.label !== undefined ? { label: lbl.label } : {}),
          ...(icon !== undefined ? { icon } : {}),
        })
      } else {
        const frame = requireFrame()

        if (!frame)
          return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
        if (
          !isFiniteNum(entry.x) ||
          !isFiniteNum(entry.y) ||
          !isFiniteNum(entry.w) ||
          !isFiniteNum(entry.h)
        ) {
          return { ok: false, error: 'ink_invalid_op', detail: `Invalid ${verb} geometry` }
        }
        if (!inBoundsRect(entry.x, entry.y, entry.w, entry.h, frame)) {
          return { ok: false, error: 'ink_out_of_bounds', detail: `${verb} outside frame` }
        }
        normalized.push({
          op: verb,
          ...common,
          x: entry.x,
          y: entry.y,
          w: entry.w,
          h: entry.h,
          ...(lbl.label !== undefined ? { label: lbl.label } : {}),
          ...(icon !== undefined ? { icon } : {}),
        })
      }
      continue
    }

    if (verb === 'circle') {
      const icon = optionalIcon()

      if (icon === null) return { ok: false, error: 'ink_invalid_op', detail: 'Unsupported icon' }
      const lbl = optionalLabel()

      if (!lbl.ok) return lbl
      if (entry.target !== undefined) {
        if (
          !isInkTargetRef(entry.target) ||
          entry.x !== undefined ||
          entry.y !== undefined ||
          entry.r !== undefined
        ) {
          return { ok: false, error: 'ink_invalid_op', detail: 'Invalid target on circle' }
        }
        normalized.push({
          op: 'circle',
          ...common,
          target: entry.target,
          ...(lbl.label !== undefined ? { label: lbl.label } : {}),
          ...(icon !== undefined ? { icon } : {}),
        })
      } else {
        const frame = requireFrame()

        if (!frame)
          return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
        if (
          !isFiniteNum(entry.x) ||
          !isFiniteNum(entry.y) ||
          !isFiniteNum(entry.r) ||
          entry.r <= 0
        ) {
          return { ok: false, error: 'ink_invalid_op', detail: 'Invalid circle geometry' }
        }
        if (
          entry.x - entry.r < 0 ||
          entry.y - entry.r < 0 ||
          entry.x + entry.r > frame.width ||
          entry.y + entry.r > frame.height
        ) {
          return { ok: false, error: 'ink_out_of_bounds', detail: 'circle outside frame' }
        }
        normalized.push({
          op: 'circle',
          ...common,
          x: entry.x,
          y: entry.y,
          r: entry.r,
          ...(lbl.label !== undefined ? { label: lbl.label } : {}),
          ...(icon !== undefined ? { icon } : {}),
        })
      }
      continue
    }

    if (verb === 'line') {
      const frame = requireFrame()

      if (!frame)
        return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
      const width = parseWidth(entry.width)

      if (width === null)
        return { ok: false, error: 'ink_invalid_op', detail: 'Invalid line width' }
      if (
        !isFiniteNum(entry.x1) ||
        !isFiniteNum(entry.y1) ||
        !isFiniteNum(entry.x2) ||
        !isFiniteNum(entry.y2)
      ) {
        return { ok: false, error: 'ink_invalid_op', detail: 'Invalid line coordinates' }
      }
      if (!inBoundsPoint(entry.x1, entry.y1, frame) || !inBoundsPoint(entry.x2, entry.y2, frame)) {
        return { ok: false, error: 'ink_out_of_bounds', detail: 'line outside frame' }
      }
      normalized.push({
        op: 'line',
        ...common,
        x1: entry.x1,
        y1: entry.y1,
        x2: entry.x2,
        y2: entry.y2,
        ...(width !== undefined ? { width } : {}),
      })
      continue
    }

    if (verb === 'arrow') {
      const width = parseWidth(entry.width)

      if (width === null)
        return { ok: false, error: 'ink_invalid_op', detail: 'Invalid arrow width' }
      if (entry.straight !== undefined && typeof entry.straight !== 'boolean') {
        return { ok: false, error: 'ink_invalid_op', detail: 'straight must be boolean' }
      }
      const lbl = optionalLabel()

      if (!lbl.ok) return lbl
      if (entry.target !== undefined) {
        if (!isInkTargetRef(entry.target)) {
          return { ok: false, error: 'ink_invalid_op', detail: 'Invalid arrow target' }
        }
        let from: InkPoint | undefined

        if (entry.from !== undefined) {
          const frame = requireFrame()

          if (!frame)
            return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
          if (
            !isPlainRecord(entry.from) ||
            !Reflect.ownKeys(entry.from).every((k) => k === 'x' || k === 'y') ||
            !isFiniteNum(entry.from.x) ||
            !isFiniteNum(entry.from.y)
          ) {
            return { ok: false, error: 'ink_invalid_op', detail: 'Invalid arrow from point' }
          }
          if (!inBoundsPoint(entry.from.x, entry.from.y, frame)) {
            return {
              ok: false,
              error: 'ink_out_of_bounds',
              detail: 'arrow from point outside frame',
            }
          }
          from = { x: entry.from.x, y: entry.from.y }
        }
        normalized.push({
          op: 'arrow',
          ...common,
          target: entry.target,
          ...(from ? { from } : {}),
          ...(lbl.label !== undefined ? { label: lbl.label } : {}),
          ...(width !== undefined ? { width } : {}),
          ...(entry.straight !== undefined ? { straight: entry.straight } : {}),
        })
      } else {
        const frame = requireFrame()

        if (!frame)
          return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
        if (
          !isFiniteNum(entry.x1) ||
          !isFiniteNum(entry.y1) ||
          !isFiniteNum(entry.x2) ||
          !isFiniteNum(entry.y2)
        ) {
          return { ok: false, error: 'ink_invalid_op', detail: 'Invalid arrow coordinates' }
        }
        if (
          !inBoundsPoint(entry.x1, entry.y1, frame) ||
          !inBoundsPoint(entry.x2, entry.y2, frame)
        ) {
          return { ok: false, error: 'ink_out_of_bounds', detail: 'arrow outside frame' }
        }
        normalized.push({
          op: 'arrow',
          ...common,
          x1: entry.x1,
          y1: entry.y1,
          x2: entry.x2,
          y2: entry.y2,
          ...(lbl.label !== undefined ? { label: lbl.label } : {}),
          ...(width !== undefined ? { width } : {}),
          ...(entry.straight !== undefined ? { straight: entry.straight } : {}),
        })
      }
      continue
    }

    if (verb === 'stroke') {
      const frame = requireFrame()

      if (!frame)
        return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
      const width = parseWidth(entry.width)

      if (width === null)
        return { ok: false, error: 'ink_invalid_op', detail: 'Invalid stroke width' }
      if (
        !Array.isArray(entry.points) ||
        entry.points.length < INK_LIMITS.minStrokePoints ||
        entry.points.length > INK_LIMITS.maxStrokePoints
      ) {
        return { ok: false, error: 'ink_invalid_op', detail: 'stroke requires 2..48 points' }
      }
      const points: InkPoint[] = []

      for (const pt of entry.points) {
        if (
          !isPlainRecord(pt) ||
          !Reflect.ownKeys(pt).every((k) => k === 'x' || k === 'y') ||
          !isFiniteNum(pt.x) ||
          !isFiniteNum(pt.y)
        ) {
          return { ok: false, error: 'ink_invalid_op', detail: 'Invalid stroke point' }
        }
        if (!inBoundsPoint(pt.x, pt.y, frame)) {
          return { ok: false, error: 'ink_out_of_bounds', detail: 'stroke point outside frame' }
        }
        points.push({ x: pt.x, y: pt.y })
      }
      normalized.push({
        op: 'stroke',
        ...common,
        points,
        ...(width !== undefined ? { width } : {}),
      })
      continue
    }

    if (verb === 'pen' || verb === 'marker') {
      const frame = requireFrame()

      if (!frame)
        return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
      const width = parseWidth(entry.width)
      const speed = parseSpeed(entry.speed)

      if (width === null || speed === null) {
        return { ok: false, error: 'ink_invalid_op', detail: `Invalid ${verb} width or speed` }
      }
      if (!isFiniteNum(entry.x) || !isFiniteNum(entry.y)) {
        return { ok: false, error: 'ink_invalid_op', detail: `Invalid ${verb} origin` }
      }
      if (!inBoundsPoint(entry.x, entry.y, frame)) {
        return { ok: false, error: 'ink_out_of_bounds', detail: `${verb} origin outside frame` }
      }
      if (
        !Array.isArray(entry.steps) ||
        entry.steps.length < INK_LIMITS.minInkSteps ||
        entry.steps.length > INK_LIMITS.maxInkSteps
      ) {
        return { ok: false, error: 'ink_invalid_op', detail: `${verb} requires 1..64 steps` }
      }
      const steps: InkPoint[] = []
      let cx = entry.x
      let cy = entry.y

      for (const delta of entry.steps) {
        if (
          !isPlainRecord(delta) ||
          !Reflect.ownKeys(delta).every((k) => k === 'x' || k === 'y') ||
          !isFiniteNum(delta.x) ||
          !isFiniteNum(delta.y)
        ) {
          return { ok: false, error: 'ink_invalid_op', detail: `Invalid ${verb} step` }
        }
        cx += delta.x
        cy += delta.y
        if (!inBoundsPoint(cx, cy, frame)) {
          return { ok: false, error: 'ink_out_of_bounds', detail: `${verb} path leaves frame` }
        }
        steps.push({ x: delta.x, y: delta.y })
      }
      normalized.push({
        op: verb,
        ...common,
        x: entry.x,
        y: entry.y,
        steps,
        speed,
        ...(width !== undefined ? { width } : {}),
      })
      continue
    }

    if (verb === 'step') {
      if (
        typeof entry.k !== 'number' ||
        !Number.isInteger(entry.k) ||
        entry.k < INK_LIMITS.minStepNumber ||
        entry.k > INK_LIMITS.maxStepNumber
      ) {
        return { ok: false, error: 'ink_invalid_op', detail: 'step k must be an integer 1..99' }
      }
      if (seenSteps.has(entry.k)) {
        return { ok: false, error: 'ink_invalid_op', detail: `Duplicate step number ${entry.k}` }
      }
      seenSteps.add(entry.k)
      const icon = optionalIcon()

      if (icon === null) return { ok: false, error: 'ink_invalid_op', detail: 'Unsupported icon' }
      const lbl = optionalLabel()

      if (!lbl.ok) return lbl
      if (entry.target !== undefined) {
        if (!isInkTargetRef(entry.target) || entry.x !== undefined || entry.y !== undefined) {
          return { ok: false, error: 'ink_invalid_op', detail: 'Invalid step target' }
        }
        normalized.push({
          op: 'step',
          ...common,
          k: entry.k,
          target: entry.target,
          ...(lbl.label !== undefined ? { label: lbl.label } : {}),
          ...(icon !== undefined ? { icon } : {}),
        })
      } else {
        const frame = requireFrame()

        if (!frame)
          return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
        if (!isFiniteNum(entry.x) || !isFiniteNum(entry.y)) {
          return { ok: false, error: 'ink_invalid_op', detail: 'Invalid step coordinates' }
        }
        if (!inBoundsPoint(entry.x, entry.y, frame)) {
          return { ok: false, error: 'ink_out_of_bounds', detail: 'step outside frame' }
        }
        normalized.push({
          op: 'step',
          ...common,
          k: entry.k,
          x: entry.x,
          y: entry.y,
          ...(lbl.label !== undefined ? { label: lbl.label } : {}),
          ...(icon !== undefined ? { icon } : {}),
        })
      }
      continue
    }

    if (verb === 'text') {
      const frame = requireFrame()

      if (!frame)
        return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
      if (!isFiniteNum(entry.x) || !isFiniteNum(entry.y)) {
        return { ok: false, error: 'ink_invalid_op', detail: 'Invalid text coordinates' }
      }
      if (!inBoundsPoint(entry.x, entry.y, frame)) {
        return { ok: false, error: 'ink_out_of_bounds', detail: 'text outside frame' }
      }
      const checked = validateTextField(entry.text, INK_LIMITS.maxTextChars, false)

      if (!checked.ok) return checked
      totalText += checked.text.length
      normalized.push({ op: 'text', ...common, x: entry.x, y: entry.y, text: checked.text })
      continue
    }

    if (verb === 'label' || verb === 'card' || verb === 'answer') {
      const icon = verb === 'answer' ? undefined : optionalIcon()

      if (icon === null) return { ok: false, error: 'ink_invalid_op', detail: 'Unsupported icon' }
      const limit =
        verb === 'label'
          ? INK_LIMITS.maxLabelChars
          : verb === 'card'
            ? INK_LIMITS.maxCardChars
            : INK_LIMITS.maxAnswerChars
      const checked = validateTextField(entry.text, limit, verb !== 'label')

      if (!checked.ok) return checked
      totalText += checked.text.length
      if (verb === 'answer') hasAnswer = true

      if (entry.target !== undefined) {
        if (!isInkTargetRef(entry.target) || entry.x !== undefined || entry.y !== undefined) {
          return { ok: false, error: 'ink_invalid_op', detail: `Invalid target on ${verb}` }
        }
        if (verb === 'answer') {
          normalized.push({ op: 'answer', ...common, target: entry.target, text: checked.text })
        } else {
          normalized.push({
            op: verb,
            ...common,
            target: entry.target,
            text: checked.text,
            ...(icon !== undefined ? { icon } : {}),
          })
        }
      } else {
        const frame = requireFrame()

        if (!frame)
          return { ok: false, error: 'ink_invalid_op', detail: 'frameId and frameSize required' }
        if (!isFiniteNum(entry.x) || !isFiniteNum(entry.y)) {
          return { ok: false, error: 'ink_invalid_op', detail: `Invalid ${verb} coordinates` }
        }
        if (!inBoundsPoint(entry.x, entry.y, frame)) {
          return { ok: false, error: 'ink_out_of_bounds', detail: `${verb} outside frame` }
        }
        if (verb === 'answer') {
          normalized.push({ op: 'answer', ...common, x: entry.x, y: entry.y, text: checked.text })
        } else {
          normalized.push({
            op: verb,
            ...common,
            x: entry.x,
            y: entry.y,
            text: checked.text,
            ...(icon !== undefined ? { icon } : {}),
          })
        }
      }
    }
  }

  const maxBudgetText = hasAnswer ? INK_LIMITS.maxAnswerRequestText : INK_LIMITS.maxTextPerRequest

  if (totalText > maxBudgetText) {
    return {
      ok: false,
      error: 'ink_too_much_text',
      detail: `Total text exceeds ${maxBudgetText} characters`,
    }
  }
  if (needsFrame && (!frameId || !frameSize)) {
    return {
      ok: false,
      error: 'ink_invalid_op',
      detail: 'frameId and frameSize required for coordinates',
    }
  }

  return {
    ok: true,
    request: {
      ...(frameId ? { frameId } : {}),
      ...(frameSize ? { frameSize } : {}),
      ...(windowId !== undefined ? { windowId } : {}),
      ops: normalized,
    },
  }
}

export function isInkRequest(value: unknown): value is NormalizedInkRequest {
  return validateInkRequest(value).ok
}

export function isInkOp(value: unknown): value is InkOp {
  if (!isPlainRecord(value) || !isInkVerb(value.op)) return false
  return validateInkRequest({
    frameId: 'check-frame',
    frameSize: { width: INK_LIMITS.maxFrameDimension, height: INK_LIMITS.maxFrameDimension },
    ops: [value],
  }).ok
}

/** Verifies simultaneous `keep` (<= 32) and total visible (<= 48) annotation budgets. */
export function checkInkBudget(
  current: InkBudgetState,
  ops: readonly InkOp[],
): { ok: true; next: InkBudgetState } | { ok: false; error: 'ink_budget' } {
  let keepCount = current.keepCount
  let visibleCount = current.visibleCount

  for (const op of ops) {
    if (op.op === 'clear') {
      keepCount = 0
      visibleCount = 0
      continue
    }
    if (op.op === 'erase') {
      continue
    }
    visibleCount += 1
    if (op.keep) keepCount += 1
    if (
      keepCount > INK_LIMITS.maxKeepAnnotations ||
      visibleCount > INK_LIMITS.maxVisibleAnnotations
    ) {
      return { ok: false, error: 'ink_budget' }
    }
  }

  return { ok: true, next: { keepCount, visibleCount } }
}

/** Short English confirmation for the model containing only ids, verbs and counts (no sensitive echo). */
export function formatInkForModel(summary: {
  drawnIds: readonly string[]
  verbs: readonly InkVerb[]
  erased?: number
  cleared?: number
}): string {
  const parts: string[] = []

  if (summary.drawnIds.length > 0) {
    parts.push(`drawn=${summary.drawnIds.length} [${summary.drawnIds.join(', ')}]`)
  } else if (summary.verbs.length > 0 && !summary.cleared && !summary.erased) {
    parts.push(`ops=${summary.verbs.join(',')}`)
  }
  if (summary.erased && summary.erased > 0) parts.push(`erased=${summary.erased}`)
  if (summary.cleared && summary.cleared > 0) parts.push(`cleared=${summary.cleared}`)

  return parts.length > 0 ? `Ink updated (${parts.join('; ')}).` : 'Ink updated.'
}

export function formatInkClearedForModel(clearedCount: number): string {
  return `The user cleared ${Math.max(0, clearedCount)} screen annotations.`
}
