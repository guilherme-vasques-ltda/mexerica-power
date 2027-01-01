// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/super-linear-regex -- What was said is at most 1000 characters here. */
// "Save this as good morning", "when I say good morning, open Mail" and "delete the request good
// morning", in any language of the app.
import { matchFolded } from './fold.ts'
import { cleanName } from './names.ts'
import { ERASE, SAVE, WHEN } from './phrase-tables.ts'
import { startsStep } from './read-step.ts'

import type { Locale } from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'

export type SavedPhrase =
  | { kind: 'save'; name: string }
  | { kind: 'when'; name: string; rest: string }
  /** `sure`: it was called a saved request, so it is about nothing else. */
  | { kind: 'erase'; name: string; sure: boolean }

/** A file is saved with its ending, and that is for whoever works on the file. */
const FILE = /\.[a-z][a-z0-9]{1,4}$/iu

const first = (phrases: readonly RegExp[], text: string) => {
  for (const phrase of phrases) {
    const found = matchFolded(phrase, text)

    if (found) return found.groups
  }

  return null
}

/** The name ends at the quotes, at a comma or, as speech has none, where something to do begins. */
function split(all: string, locale: Locale): { name: string; rest: string } | null {
  const quoted = /^["“”„«「]([^"“”„«»「」]+)["”“»」][\s,:،、，]*(.+)$/su.exec(all)

  if (quoted) return { name: quoted[1]!, rest: quoted[2]! }
  const places = [...all.matchAll(/\s*[,:،、，]\s*|\s+/gu)]
  const marks = places.filter(([mark]) => mark.trim())
  const at = [...marks, ...places].find((place) =>
    startsStep(all.slice(place.index + place[0].length), locale),
  )
  const place = at ?? marks[0]

  return place
    ? { name: all.slice(0, place.index), rest: all.slice(place.index + place[0].length) }
    : null
}

export function readPhrase(said: string, locale: Locale): SavedPhrase | null {
  const text = said.trim().replace(/(?<![\s.!。！])[\s.!。！]+$/u, '')

  if (!text || text.length > 1000 || /[?？\n]/u.test(text)) return null
  const saved = first(SAVE, text)?.name

  if (saved) return FILE.test(saved) ? null : { kind: 'save', name: cleanName(saved) }
  const erased = first(ERASE, text)

  if (erased?.name)
    return { kind: 'erase', name: cleanName(erased.name), sure: erased.sure !== undefined }
  const when = first(WHEN, text)

  if (!when) return null
  const parts = when.all
    ? split(when.all, locale)
    : { name: when.name ?? '', rest: when.rest ?? '' }

  return parts?.rest ? { kind: 'when', name: cleanName(parts.name), rest: parts.rest } : null
}
