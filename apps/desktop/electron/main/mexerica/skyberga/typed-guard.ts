// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isActionIntent } from '../../../../../../packages/skyberga/src/v1.2.ts'

import {
  BYPASS_ANYWHERE,
  isShellExpansionRisk,
  withoutShellExpansions,
} from './typed-guard-shell.ts'
import { keyEffect } from './typed-guard-keys.ts'
import { EMPTY, applyChunk, isIdle } from './typed-guard-line.ts'
import type { ScopeState } from './typed-guard-line.ts'
import {
  AGENTS,
  AGENT_PACKAGES,
  BYPASS_FLAGS,
  BYPASS_FLAG_PAIRS,
  MAX_TRACKED_SCOPES,
  SEGMENT_SEPARATORS,
  SHORT_BYPASS_CHARS,
} from './typed-guard-rules.ts'

export { TYPED_LINE_CAP } from './typed-guard-rules.ts'
export { withoutShellExpansions } from './typed-guard-shell.ts'
export type SelfLaunchVerdict = 'deny' | 'confirm'

const MAX_NESTING_DEPTH = 3

const commandBase = (word: string) =>
  (word.split(/[\\/]/u).pop() ?? '').replace(/\.(?:exe|cmd|ps1|bat)$/iu, '').toLowerCase()

function normalizePackage(word: string): string {
  const lower = word.toLowerCase()
  const at = lower.indexOf('@', lower.startsWith('@') ? 1 : 0)

  return at > 0 ? lower.slice(0, at) : lower
}

function matchAgentToken(word: string): string | null {
  const base = commandBase(word)

  if (AGENTS.has(base)) return base
  const pkg = normalizePackage(word)

  if (AGENT_PACKAGES.has(pkg)) return pkg
  const pkgBase = commandBase(pkg)

  return AGENTS.has(pkgBase) ? pkgBase : null
}

/** Applies backspace/DEL control characters without discarding completed lines. */
export function normalizeBackspaces(input: string): string {
  let out = ''

  for (const ch of input) {
    if (ch === '\b' || ch === '\u007f') out = out.slice(0, -1)
    else out += ch
  }

  return out
}

function splitCommandSegments(input: string): string[][] {
  const segments: string[][] = []
  let words: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null

  const pushWord = () => {
    if (!current) return
    words.push(current)
    current = ''
  }
  const pushSegment = () => {
    pushWord()
    if (words.length === 0) return
    segments.push(words)
    words = []
  }

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!

    if (ch === '\\' && quote !== "'" && i + 1 < input.length) {
      current += input[i + 1]!
      i++
    } else if (quote) {
      if (ch === quote) quote = null
      else current += ch
    } else if (ch === '"' || ch === "'") quote = ch
    else if (SEGMENT_SEPARATORS.has(ch)) pushSegment()
    else if (/\s/u.test(ch)) pushWord()
    else current += ch
  }
  pushSegment()

  return segments
}

function isShortBypass(agent: string, arg: string): boolean {
  if (agent === 'cursor-agent' && arg === '--force') return true
  const chars = SHORT_BYPASS_CHARS[agent]

  if (!chars || !/^-[a-zA-Z]+$/u.test(arg)) return false

  return chars.some((flag) => arg.slice(1).includes(flag))
}

function hasBypassFlag(agent: string, args: readonly string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    const next = args[i + 1] ?? ''

    if (BYPASS_FLAGS.some((rx) => rx.test(arg))) return true
    if (BYPASS_FLAG_PAIRS.some(([flag, val]) => flag.test(arg) && val.test(next))) return true
    if (isShortBypass(agent, arg)) return true
  }

  return false
}

function segmentVerdict(words: readonly string[]): SelfLaunchVerdict | null {
  let verdict: SelfLaunchVerdict | null = null

  for (let i = 0; i < words.length; i++) {
    const agent = matchAgentToken(words[i])

    if (!agent) continue
    if (hasBypassFlag(agent, words.slice(i + 1))) return 'deny'
    verdict = 'confirm'
  }

  return verdict
}

function nestedWordPayloads(words: readonly string[]): string[] {
  const payloads: string[] = []

  for (const word of words) if (/\s/u.test(word)) payloads.push(word)

  return payloads
}

function extractSubstitutions(input: string): string[] {
  const found: string[] = []

  for (const match of input.matchAll(/\$\(([^()]{1,512})\)/gu)) if (match[1]) found.push(match[1])

  return found
}

function inspectSelfLaunch(source: string, depth: number): SelfLaunchVerdict | null {
  if (depth > MAX_NESTING_DEPTH) return 'deny'
  let verdict: SelfLaunchVerdict | null = null

  for (const sub of extractSubstitutions(source)) {
    const subVerdict = inspectSelfLaunch(sub, depth + 1)

    if (subVerdict === 'deny') return 'deny'
    if (subVerdict) verdict = subVerdict
  }
  for (const words of splitCommandSegments(source)) {
    const seg = segmentVerdict(words)

    if (seg === 'deny') return 'deny'
    if (seg) verdict = seg
    for (const payload of nestedWordPayloads(words)) {
      const nested = inspectSelfLaunch(payload, depth + 1)

      if (nested === 'deny') return 'deny'
      if (nested) verdict = nested
    }
  }

  return verdict
}

/** Detects coding-agent CLI launches; returns 'deny' on permission/sandbox bypass flags. */
export function detectSelfLaunch(text: string): SelfLaunchVerdict | null {
  return inspectSelfLaunch(normalizeBackspaces(text).replace(/\\\r?\n/gu, ''), 0)
}

/** A line the shell would expand is denied when, with expansions removed, it carries a bypass or a destructive command. */
export function isOpaqueRisk(text: string, isDestructive: (value: string) => boolean): boolean {
  if (!/[$`]/u.test(text)) return false
  const plain = withoutShellExpansions(text)

  return (
    BYPASS_ANYWHERE.some((rx) => rx.test(plain)) ||
    detectSelfLaunch(plain) === 'deny' ||
    isDestructive(plain)
  )
}

/** Keyed by the target window alone: text already typed stays there when the session or generation changes. */
function scopeKeyOf(target: { appPid: number; windowId: number }): string {
  return `${target.appPid}:${target.windowId}`
}

/** Tracks typed lines per target window so split commands are validated fail-closed. */
export class TypedLineTracker {
  private readonly scopes = new Map<string, ScopeState>()

  preview(scopeKey: string, chunk: string): { text: string; overflow: boolean } {
    const existing = this.scopes.get(scopeKey) ?? EMPTY
    const combined = normalizeBackspaces(existing.buffer + chunk)

    return { text: combined, overflow: applyChunk(existing, chunk, true).overflow }
  }

  commit(scopeKey: string, chunk: string): void {
    this.store(scopeKey, applyChunk(this.scopes.get(scopeKey) ?? EMPTY, chunk))
  }

  private store(scopeKey: string, next: ScopeState): void {
    if (!this.scopes.has(scopeKey) && this.scopes.size >= MAX_TRACKED_SCOPES) {
      let evict: string | undefined

      for (const [key, state] of this.scopes) {
        if (isIdle(state)) {
          evict = key
          break
        }
      }
      if (evict === undefined) return
      this.scopes.delete(evict)
    }
    this.scopes.set(scopeKey, next)
  }

  isDenied(
    target: { appPid: number; windowId: number },
    chunk: string,
    isDestructive: (value: string) => boolean,
    shellTarget = false,
  ): boolean {
    const scopeKey = scopeKeyOf(target)
    const cleanChunk = normalizeBackspaces(chunk)
    const { text: combined, overflow } = this.preview(scopeKey, chunk)

    return (
      this.isFull(scopeKey) ||
      overflow ||
      (shellTarget && this.scopes.get(scopeKey)?.unread === true && /[\n\r]/u.test(chunk)) ||
      isOpaqueRisk(combined, isDestructive) ||
      (shellTarget && isShellExpansionRisk(combined, isDestructive)) ||
      isDestructive(cleanChunk) ||
      isDestructive(combined) ||
      detectSelfLaunch(cleanChunk) === 'deny' ||
      detectSelfLaunch(combined) === 'deny'
    )
  }

  /** Every tracked window holds a pending line, so a new window cannot be tracked without forgetting one. */
  private isFull(scopeKey: string): boolean {
    if (this.scopes.has(scopeKey) || this.scopes.size < MAX_TRACKED_SCOPES) return false
    for (const state of this.scopes.values()) if (isIdle(state)) return false

    return true
  }

  recordDispatched(value: unknown): void {
    if (!isActionIntent(value)) return
    if (value.action === 'type_text' || value.action === 'browser_type')
      this.commit(scopeKeyOf(value.target), value.args.text)
    else if (value.action === 'browser_navigate') this.scopes.delete(scopeKeyOf(value.target))
  }

  /** A key sent to a window: what it types, or that the line can no longer be followed. */
  recordKey(
    target: { appPid: number; windowId: number },
    keys: string,
    certain: boolean,
    shellTarget: boolean,
  ): void {
    const scopeKey = scopeKeyOf(target)
    const effect = keyEffect(keys)

    if (certain && effect.clears) this.scopes.delete(scopeKey)
    else if (certain && effect.types) this.commit(scopeKey, effect.types)
    else if (effect.types || effect.clears || effect.unread) {
      if (effect.types && !/[\b\n]/u.test(effect.types)) this.commit(scopeKey, effect.types)
      if (shellTarget)
        this.store(scopeKey, { ...(this.scopes.get(scopeKey) ?? EMPTY), unread: true })
    }
  }

  clear(): void {
    this.scopes.clear()
  }

  current(scopeKey: string): string {
    return this.scopes.get(scopeKey)?.buffer ?? ''
  }
}
