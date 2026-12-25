// What a tool did without asking, read from its result: which action it was, so the app can undo it.
import { objectOf, payloadOf } from '../chat/tool-payload.ts'

import { ACTION_ID, ALONE_KINDS } from './types.ts'

import type { AloneKind, Change } from './types.ts'
import type { Part } from '../../components/agent/panel/parts.ts'

export type Acted = { id: string; teamId: string }
export type ActedLineItem = Acted & {
  kind: Extract<AloneKind, 'bot_face' | 'rename'>
  title: string
  change: Change
}

const TOOL = /(?:^|__|: )(?:rename_conversation|mexerica_settings_propose)$/u
const SAVED = /(?:^|__|: )personal_(?:(?:person|note)_(?:create|update)|task_update)$/u
const short = (value: unknown) => (typeof value === 'string' ? value.slice(0, 200) : null)

export function changesOf(value: unknown): Change[] | undefined {
  if (!Array.isArray(value)) return
  const changes = value.slice(0, 10).flatMap((row) => {
    const change = objectOf(row)
    const [field, from, to] = [short(change?.field), short(change?.from), short(change?.to)]

    return field && from !== null && to !== null ? [{ field, from, to }] : []
  })

  return changes.length ? changes : undefined
}

export function actedOf(value: unknown): Acted | undefined {
  const acted = objectOf(value)
  const { id, teamId } = acted ?? {}

  if (typeof id !== 'string' || !ACTION_ID.test(id) || typeof teamId !== 'string' || !teamId) return

  return { id, teamId }
}

/** A new name or face the chat shows as one line; a result without an action stays a plain step. */
export function readActed(toolName: string, output: unknown): ActedLineItem | null {
  if (!TOOL.test(toolName)) return null
  const raw = objectOf(payloadOf(output)?.acted)
  const acted = actedOf(raw)
  const kind = ALONE_KINDS.find((each) => each === raw?.kind)
  const change = changesOf(raw?.changes)?.[0]

  if (!acted || !change || (kind !== 'rename' && kind !== 'bot_face')) return null

  return { ...acted, kind, title: short(raw?.title) ?? '', change }
}

/** What was done without asking stays in sight with its undo, out of the turn's folded steps. */
export function isActedPart(part: Part): boolean {
  if (part.type !== 'tool' || part.state !== 'output-available') return false
  if (!SAVED.test(part.toolName)) return readActed(part.toolName, part.output) !== null
  const payload = payloadOf(part.output)

  return (
    actedOf(objectOf(payload?.created ?? payload?.updated ?? payload?.edited)?.acted) !== undefined
  )
}
