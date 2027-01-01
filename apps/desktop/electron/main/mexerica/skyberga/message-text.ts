// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The message the question shows before it goes: what its field holds now, never what the AI wrote.
import { isShownMessage } from '../../../../../../packages/skyberga/src/bar.ts'
import { holdsSecret } from './saved/secrets.ts'
import { textFingerprint } from './step-draft.ts'

/** The rules for secrets are for short texts, so a long one is read in parts that overlap. */
const PART = 2000
const OVERLAP = 200

function hasSecret(text: string) {
  for (let from = 0; from === 0 || from + OVERLAP < text.length; from += PART - OVERLAP)
    if (holdsSecret(text.slice(from, from + PART))) return true

  return false
}

/** Marks that are not seen, or that turn what is read, such as the ones for the right to left. */
const UNSEEN = /[^\P{Cc}\n]|[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufffc]/gu

/** What a question shows, and the mark of the whole text a yes to it is good for. */
export type MessageShown = { message?: string | null; mark: string | null }

export function messageShown(raw: string | null): MessageShown {
  if (raw === null) return { mark: null }
  const mark = textFingerprint(raw)
  const text = raw
    .replace(/\r\n?|[\u2028\u2029]/gu, '\n')
    .replace(/\t/gu, ' ')
    .replace(UNSEEN, '')
    .trim()

  if (!isShownMessage(text)) return { mark }

  return { message: hasSecret(text) ? null : text, mark }
}
