// The summary of a recording, asked for after its note is saved so the transcript is never at risk.
// It lives outside the page: leaving Notes does not lose a summary on its way.
import { useSyncExternalStore } from 'react'

import {
  addMeetingSummary,
  meetingSection,
  meetingSummarySections,
} from '../../../../../packages/personal-areas/src/meeting-note'
import { MAX_SUMMARY_TRANSCRIPT } from '../../../../../packages/personal-areas/src/meeting-summary'

import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { apply, fieldsOf } from '../personal-notes/actions'
import { notesCall, NotesError, notesKeys } from '../personal-notes/client'
import { draftKey, hasDraft } from '../personal-notes/drafts'

import type {
  MeetingPoint,
  MeetingSummary,
} from '../../../../../packages/personal-areas/src/meeting-summary'
import type { Note, NoteFields, NotesScope } from '../personal-notes/contract'

/** `body` is the note's text when the summary was asked for: only that exact text is filled alone. */
export type SummaryState =
  | { status: 'working' }
  | { status: 'ready'; body: string; summary: MeetingSummary }
  | { status: 'failed'; code: string }

const states = new Map<string, SummaryState>()
/** Notes open in an editor, which places the summary itself: a write from here would conflict. */
const editors = new Set<string>()
const listeners = new Set<() => void>()

function set(key: string, state?: SummaryState) {
  if (state) states.set(key, state)
  else states.delete(key)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export const useMeetingSummary = (key: string): SummaryState | undefined =>
  useSyncExternalStore(subscribe, () => states.get(key))

export const clearMeetingSummary = (key: string): void => set(key)

export function editingMeeting(key: string): () => void {
  editors.add(key)

  return () => {
    editors.delete(key)
  }
}

const headings = () => ({
  summary: t('Summary'),
  decisions: t('Decisions'),
  actionItems: t('Next steps'),
})

/** What was said, from a note that has a transcript and no summary yet. */
export function transcriptToSummarize(body: string): string | null {
  const words = headings()
  const done = Object.values(words).some((heading) => meetingSection(body, heading) !== null)

  return done ? null : meetingSection(body, t('Transcript'), true) || null
}

/** The excerpt only repeats how the transcript begins; with a summary there it has no use. */
function withoutExcerpt(body: string): string {
  const mark = `\n\n${t('Transcript excerpt')}\n`
  const from = body.indexOf(mark)
  const to = body.indexOf(`\n\n${t('Transcript')}\n`)

  if (from < 0 || to < from) return body
  const excerpt = body.slice(from + mark.length, to).replace(/…$/u, '')

  return body.slice(to).includes(excerpt) ? body.slice(0, from) + body.slice(to) : body
}

const quoted = ({ text, quote }: MeetingPoint) => `${text}\n  “${quote}”`

/** The note with its summary, or null when it does not fit. */
export function withMeetingSummary(
  { title, body }: Pick<NoteFields, 'title' | 'body'>,
  summary: MeetingSummary,
): Pick<NoteFields, 'title' | 'body'> | null {
  const next = addMeetingSummary(
    withoutExcerpt(body),
    meetingSummarySections(
      {
        summaryBullets: summary.summary,
        decisions: summary.decisions.map(quoted),
        actionItems: summary.nextSteps.map(quoted),
      },
      headings(),
    ),
  )

  if (next === null) return null

  // A title the person chose is never replaced.
  return { title: title === t('Local meeting') ? summary.title || title : title, body: next }
}

async function placeInClosedNote(
  scope: NotesScope,
  id: string,
  body: string,
  summary: MeetingSummary,
) {
  const key = draftKey(scope, id)
  const mine = () => !editors.has(key) && !hasDraft(key)

  if (!mine()) return
  const note = (await notesCall(scope, { kind: 'read', id })) as Note
  const next = note.body === body ? withMeetingSummary(note, summary) : null

  if (!next || !mine()) return
  await apply(scope, {
    kind: 'note.edit',
    id,
    baseRev: note.rev,
    fields: { ...fieldsOf(note), ...next },
  })
  set(key)
  void queryClient.invalidateQueries({ queryKey: notesKeys.note(scope, id) })
}

export async function summarizeMeetingNote(
  scope: NotesScope,
  { id, body }: { id: string; body: string },
): Promise<void> {
  const key = draftKey(scope, id)
  const transcript = transcriptToSummarize(body)

  if (!transcript || states.get(key)?.status === 'working') return
  set(key, { status: 'working' })
  let summary: MeetingSummary

  try {
    const reply = (await notesCall(scope, {
      kind: 'summarize',
      transcript: transcript.slice(0, MAX_SUMMARY_TRANSCRIPT),
      locale,
    })) as { summary: MeetingSummary }

    summary = reply.summary
  } catch (error) {
    set(key, { status: 'failed', code: (error instanceof NotesError && error.code) || 'unknown' })

    return
  }
  if (summary.summary.length + summary.decisions.length + summary.nextSteps.length === 0) {
    set(key, { status: 'failed', code: 'empty' })

    return
  }
  set(key, { status: 'ready', body, summary })
  // Not placed is not lost: the note offers it when the person opens it.
  await placeInClosedNote(scope, id, body, summary).catch(() => undefined)
}
