import { db } from '@/lib/db'
import { logEvent } from '@/lib/observability'

import { DEFAULT_RESPONSE_STYLE, normalizeResponseStyle, RESPONSE_STYLE_MAX_CHARS } from './style'

import type { EffectiveResponseStyle, ResponseStylePatch } from './style'

export const RESPONSE_STYLE_COLLECTION = 'mexerica_response_style'

/** The same canonical team key the deletion registry matches on: ids come in any letter case. */
const key = (teamId: string) => teamId.trim().toLowerCase()

const styles = () => db().collection<{ _id: string; text: string }>(RESPONSE_STYLE_COLLECTION)

const effective = (saved: string | undefined): EffectiveResponseStyle => {
  const text = saved ? normalizeResponseStyle(saved) : ''

  return text
    ? { text, maxChars: RESPONSE_STYLE_MAX_CHARS, isDefault: false }
    : { text: DEFAULT_RESPONSE_STYLE, maxChars: RESPONSE_STYLE_MAX_CHARS, isDefault: true }
}

/** The team's style; an unreadable one is the default, so a turn never fails over it. */
export async function readResponseStyle(teamId: string): Promise<EffectiveResponseStyle> {
  try {
    return effective((await styles().findOne({ _id: key(teamId) }))?.text)
  } catch (error) {
    logEvent('warn', 'agent.response_style.read_failed', {
      teamId,
      message: error instanceof Error ? error.message : String(error),
    })

    return effective(undefined)
  }
}

/** Saves the text, or erases the saved one for a reset, an empty text or the default itself. */
export async function saveResponseStyle(
  teamId: string,
  patch: ResponseStylePatch,
): Promise<EffectiveResponseStyle> {
  const text = 'text' in patch ? patch.text : ''

  if (!text || text === DEFAULT_RESPONSE_STYLE) await styles().deleteOne({ _id: key(teamId) })
  else await styles().updateOne({ _id: key(teamId) }, { $set: { text } }, { upsert: true })

  return readResponseStyle(teamId)
}

export const eraseResponseStyle = (teamId: string) => styles().deleteOne({ _id: key(teamId) })
