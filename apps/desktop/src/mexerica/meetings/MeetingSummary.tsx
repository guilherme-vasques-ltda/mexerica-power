import { ListPlus, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'

import { readMeetingSteps } from '../../../../../packages/personal-areas/src/meeting-note'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { draftKey } from '../personal-notes/drafts'
import { newOperation, request, usePersonalTasksEnabled } from '../personal-tasks/client'
import { INBOX } from '../personal-tasks/contract'

import {
  clearMeetingSummary,
  editingMeeting,
  summarizeMeetingNote,
  transcriptToSummarize,
  useMeetingSummary,
  withMeetingSummary,
} from './meetingSummaryStore'
import { SharedComputerNote } from './SharedComputerNote'

import type { NoteFields, NotesScope } from '../personal-notes/contract'

type Draft = Pick<NoteFields, 'title' | 'body'>

function failure(code: string): string {
  switch (code) {
    case 'empty':
      return t('There was nothing to summarize in this recording.')
    case 'meeting_summary_no_model':
      return t(
        'To create the summary, connect Mexerica AI, Claude or an API key in “Connect your AI”.',
      )
    case 'meeting_summary_offline':
      return t('The computer with your AI is off. Turn it on and try again.')
    case 'meeting_summary_sign_in':
      return t('Your AI needs you to sign in again. Open “Connect your AI”.')
    case 'meeting_summary_timeout':
      return t('The summary took too long. Try again.')
    default:
      return t('Could not create the summary. Try again.')
  }
}

/**
 * The summary of the meeting note open in the editor. It fills the text alone only while that text
 * is the one it was asked for; after any change by the person it waits for their click.
 */
export function MeetingSummaryLine({
  scope,
  id,
  draft,
  available,
  disabled,
  onChange,
}: {
  scope: NotesScope
  id: string
  draft: Draft
  available: boolean
  disabled: boolean
  onChange: (next: Draft) => void
}) {
  const key = draftKey(scope, id)
  const state = useMeetingSummary(key)
  const untouched = state?.status === 'ready' && state.body === draft.body

  useEffect(() => editingMeeting(key), [key])

  const add = () => {
    if (state?.status !== 'ready') return
    const next = withMeetingSummary(draft, state.summary)

    if (!next) {
      toast.error(t('The note is full'), t('Remove some text to fit the summary.'))

      return
    }
    clearMeetingSummary(key)
    onChange(next)
  }

  useEffect(() => {
    if (untouched && !disabled) add()
  })

  if (!state && !(available && transcriptToSummarize(draft.body))) return null
  const ask = () => void summarizeMeetingNote(scope, { id, body: draft.body })

  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-secondary">
      {state && (
        <p role="status" className="min-w-0 flex-1">
          {state.status === 'working'
            ? t('Creating the summary…')
            : state.status === 'ready'
              ? t('The summary is ready.')
              : failure(state.code)}
        </p>
      )}
      {state?.status !== 'working' && (
        <Button
          size="xs"
          variant="secondary"
          disabled={disabled}
          onClick={state?.status === 'ready' ? add : ask}
        >
          <Sparkles className="size-3" aria-hidden />
          {state?.status === 'ready'
            ? t('Add summary')
            : state
              ? t('Try again')
              : t('Create summary')}
        </Button>
      )}
      {available && state?.status !== 'ready' && <SharedComputerNote scope={scope} />}
    </div>
  )
}

/** Steps already turned into tasks while the app is open, by note. */
const created = new Set<string>()

/** Each next step of the note can become a task in My tasks, one click each and never on its own. */
export function MeetingNextSteps({
  scope,
  id,
  draft,
  disabled,
}: {
  scope: NotesScope
  id: string
  draft: Draft
  disabled: boolean
}) {
  const tasks = usePersonalTasksEnabled(scope.teamId, scope.userId)
  const [busy, setBusy] = useState<string>()
  const steps = readMeetingSteps(draft.body, t('Next steps'))

  if (!tasks || steps.length === 0) return null

  async function create({ text, quote }: (typeof steps)[number], key: string) {
    setBusy(key)
    const reply = await request(scope, {
      kind: 'apply',
      operation: newOperation({
        kind: 'item.create',
        id: crypto.randomUUID(),
        fields: {
          title: text.slice(0, 300),
          notes: [draft.title, quote].filter(Boolean).join('\n').slice(0, 2_000),
          listId: INBOX,
          priority: 'none',
          due: null,
        },
      }),
    })

    if (reply.ok) created.add(key)
    else toast.error(t('Could not create the task'), t('Check your connection and try again.'))
    setBusy(undefined)
  }

  return (
    <section aria-label={t('Next steps')} className="rounded-md border border-main px-3 py-2">
      <h3 className="py-1 text-[12.5px] font-semibold text-main">{t('Next steps')}</h3>
      <ul>
        {steps.map((step, index) => {
          const key = JSON.stringify([id, step.text])
          const done = created.has(key)

          return (
            <li key={`${String(index)}-${step.text}`} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 text-[13px] text-main">
                {step.text}
                {step.quote && (
                  <span className="block text-[12px] text-secondary">{step.quote}</span>
                )}
              </span>
              <Button
                size="xs"
                variant="ghost"
                aria-label={`${done ? t('Task created') : t('Create task')}: ${step.text}`}
                disabled={disabled || done || busy !== undefined}
                onClick={() => void create(step, key)}
              >
                {!done && <ListPlus className="size-3.5" aria-hidden />}
                {done ? t('Task created') : t('Create task')}
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
