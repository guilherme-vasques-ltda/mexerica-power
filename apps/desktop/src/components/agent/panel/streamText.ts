// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { textDeltaInsertionIndex } from '../../../lib/agentMessagePartOrder.ts'
import { clockLabel } from '../../../mexerica/clock-format/preference.ts'

import { isHiddenMemoryIngestPart } from './parts.ts'
import { uid } from './stall.ts'
import { replyId } from './turnBoundaries.ts'
import { t } from '../../../i18n/index.ts'

import type { Message, Tab } from './model.ts'
import type { Part } from './parts.ts'

export function appendTextDelta(parts: Part[], delta: string): Part[] {
  if (!delta) return parts
  const insertAt = textDeltaInsertionIndex(parts)
  const previous = parts[insertAt - 1]

  if (previous?.type === 'text') {
    const next = parts.slice()

    next[insertAt - 1] = { ...previous, text: previous.text + delta }

    return next
  }
  const next = parts.slice()

  next.splice(insertAt, 0, { type: 'text', text: delta })

  return next
}

// Pure tab-level fold of a text delta into the trailing assistant message,
// creating one if needed. Used both by the live setTabs path (appendTextToStream)
// and by handleEndEvent to compute a post-flush snapshot in-place so the resume
// payload reflects every chunk the user just saw — not a stale tabsRef value.
export function foldTextDeltaIntoTab(tab: Tab, delta: string): Tab {
  if (!delta) return tab
  const msgs = tab.messages.slice()
  const last = msgs[msgs.length - 1]
  let assistant: Message

  if (last?.role === 'assistant') {
    assistant = last
  } else {
    assistant = { id: replyId(tab, uid), role: 'assistant', parts: [] }
    msgs.push(assistant)
  }
  const nextParts = appendTextDelta(assistant.parts, delta)

  if (nextParts === assistant.parts) return tab
  msgs[msgs.length - 1] = { ...assistant, parts: nextParts }

  // Text on screen ends the phase before it, in the same render.
  const phase = tab.phase === 'stopping' ? tab.phase : null

  return { ...tab, connected: true, phase, messages: msgs }
}

export function lastVisiblePartIndex(parts: Part[]): number {
  return parts.reduce((lastTextIndex, part, partIndex) => {
    const visibleText = part.type === 'text' && part.text.trim().length > 0
    const visibleTool = part.type === 'tool' && part.toolName !== 'skill'
    const visibleMemoryEvent = part.type === 'memory-ingest' && !isHiddenMemoryIngestPart(part)

    return visibleText || visibleTool || visibleMemoryEvent ? partIndex : lastTextIndex
  }, -1)
}

// Wall-clock span of a turn's tool activity: earliest tool start → latest tool
// finish. Null when no tool carries timestamps (e.g. a narration-only turn).
export function turnWorkSeconds(parts: Part[]): number | null {
  let start = Infinity
  let end = -Infinity

  for (const p of parts) {
    if (p.type !== 'tool' || typeof p.startedAt !== 'number') continue
    start = Math.min(start, p.startedAt)
    end = Math.max(end, p.completedAt ?? p.startedAt)
  }
  if (!Number.isFinite(start)) return null

  return Math.max(0, Math.round((end - start) / 1000))
}

export function formatMessageTimestamp(ms: number, now = new Date()): string {
  const d = new Date(ms)

  if (d.toDateString() === now.toDateString()) return clockLabel(d)

  return clockLabel(d, {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  })
}

export function formatWorkDuration(totalSeconds: number): string {
  const s = Math.max(1, totalSeconds)

  if (s < 60) return t('{s}s', { s })
  const m = Math.floor(s / 60)

  if (m < 60) return s % 60 > 0 ? t('{m}m {s}s', { m, s: s % 60 }) : t('{m}m', { m })
  const h = Math.floor(m / 60)

  return m % 60 > 0 ? t('{h}h {m}m', { h, m: m % 60 }) : t('{h}h', { h })
}

export function assistantPartKey(
  part: Part,
  index: number,
  counts: Record<string, number>,
): string {
  if (part.type === 'tool') return `tool:${part.toolCallId}`
  if (part.type === 'memory-ingest') return `memory:${part.id}`
  if (part.type === 'memory-provenance') return `memprov:${part.id}`
  if (part.type === 'turn-interrupted') return `interrupted:${part.id}`
  const countFor = (type: string) => {
    const next = counts[type] ?? 0

    counts[type] = next + 1

    return next
  }

  if (part.type === 'text') return `text:${String(countFor('text'))}`
  if (part.type === 'reasoning') return `reasoning:${String(countFor('reasoning'))}`
  if (part.type === 'step-start') return `step:${String(countFor('step'))}`
  if (part.type === 'local-file')
    return `file:${String(part.path || index)}:${String(countFor('file'))}`
  if (part.type === 'image')
    return `img:${String(part.fileName || index)}:${String(countFor('img'))}`
  if (part.type === 'transfer-upload')
    return `transfer:${part.groupId}:${String(countFor('transfer'))}`

  return `part:${String(index)}`
}
