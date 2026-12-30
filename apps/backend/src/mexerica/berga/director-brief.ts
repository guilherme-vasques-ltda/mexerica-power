// The Director's one card in the brief: its last summary, up to five lines. It interrupts only
// when the wake judged it worth a notice, and quiet hours and focus still hold it back.
import { isHiddenSession } from '@/lib/identity/token-team-scope'

import { countLine } from './brief-cards'
import { DAY } from './brief-policy'
import { stillVisible } from './director-gate'
import { readDirector } from './director-store'

import type { BriefWords } from './brief-copy'
import type { BriefScope } from './brief-store'
import type { Draft } from './brief-types'
import type { DirectorDoc, DirectorLine } from './director-store'

function detailOf(lines: readonly DirectorLine[], words: BriefWords): string {
  const count = (pick: (line: DirectorLine) => boolean) => lines.filter(pick).length

  return countLine(words, [
    ['askedDecision', count((l) => l.reason === 'decision')],
    ['failedOrStuck', count((l) => l.reason === 'failed' || l.reason === 'blocked')],
    ['suggestionReady', count((l) => l.verdict === 'unblocked')],
    ['stoppedNeedsYou', count((l) => l.reason === 'stalled' || l.reason === 'model_needs_you')],
    ['finished', count((l) => l.verdict === 'finished')],
  ]).join(' · ')
}

export function directorDraft(doc: DirectorDoc | null, now: Date, words: BriefWords): Draft | null {
  const summary = doc?.summary

  if (!doc || doc.settings.mode === 'off' || !summary?.lines.length) return null
  if (now.getTime() - summary.at.getTime() > DAY) return null
  const first = summary.lines.find((line) => line.verdict !== 'finished') ?? summary.lines[0]

  return {
    id: summary.id,
    title: words.say('directorTitle'),
    detail: detailOf(summary.lines, words),
    ...(first ? { sessionId: first.sessionId } : {}),
    at: summary.at.toISOString(),
    source: 'tasks',
    kind: 'director',
    critical: summary.notice,
    verified: [words.say('directorSeen')],
    unverified: [words.say('directorRest')],
    director: { lines: summary.lines },
  }
}

/** The card as the person may see it now: lines for tasks they can no longer open drop out. */
export async function readDirectorDraft(
  scope: BriefScope,
  now: Date,
  words: BriefWords,
): Promise<Draft | null> {
  const doc = await readDirector(scope)
  const summary = doc?.summary

  if (!doc || !summary?.lines.length) return null
  const visible = await stillVisible(
    scope,
    summary.lines.map((line) => line.sessionId),
  )

  return directorDraft(
    {
      ...doc,
      summary: {
        ...summary,
        lines: summary.lines.filter(
          (l) => visible.has(l.sessionId) && !isHiddenSession(l.sessionId),
        ),
      },
    },
    now,
    words,
  )
}
