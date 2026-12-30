import { ListPlus } from 'lucide-react'
import { useMemo, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { usePersonalTasksCapability } from '../personal-tasks/client'

import { meetingSteps } from './meetingSteps'
import { useMeetingTasks } from './meetingTasks'

import type { NoteFields, NotesScope } from '../personal-notes/contract'

/** The steps stay in the note; the person decides which ones become tasks. */
export function MeetingNextSteps({
  scope,
  id,
  draft,
  disabled,
  onOpenTask,
}: {
  scope: NotesScope
  id: string
  draft: Pick<NoteFields, 'title' | 'body'>
  disabled: boolean
  onOpenTask?: (taskId: string) => void
}) {
  const steps = useMemo(() => meetingSteps(draft.body, t('Next steps')), [draft.body])
  const access = usePersonalTasksCapability(scope, steps.length > 0)
  const linked = access.data?.features.has('meetingTasks') ?? false
  const tasks = useMeetingTasks(scope, id, linked && steps.length > 0)
  const links = useMemo(
    () => new Map(tasks.links.data?.map((link) => [link.stepId, link])),
    [tasks.links.data],
  )
  const [recreate, setRecreate] = useState<{ stepId: string; taskId: string }>()

  if (!access.data || steps.length === 0) return null
  const blocked =
    disabled ||
    Boolean(tasks.creating) ||
    (linked ? !tasks.links.data || tasks.links.isError : access.isFetching)
  const stepToRecreate = steps.find((step) => step.id === recreate?.stepId)
  const create = ({ id: stepId, text, quote }: (typeof steps)[number], replaceTaskId?: string) =>
    tasks.create({
      stepId,
      title: text.slice(0, 300),
      notes: [draft.title, quote].filter(Boolean).join('\n').slice(0, 2_000),
      replaceTaskId,
    })

  return (
    <section aria-label={t('Next steps')} className="rounded-md border border-main px-3 py-2">
      <h3 className="py-1 text-[12.5px] font-semibold text-main">{t('Next steps')}</h3>
      {linked && tasks.links.isError && (
        <div className="flex items-center gap-2 text-[12.5px] text-secondary">
          <span role="status">{t('Could not check meeting tasks')}</span>
          <Button
            size="xs"
            variant="secondary"
            disabled={disabled || tasks.links.isFetching}
            onClick={() => void tasks.links.refetch()}
          >
            {t('Try again')}
          </Button>
        </div>
      )}
      {linked && tasks.links.isPending && (
        <p role="status" className="text-[12.5px] text-secondary">
          {t('Loading my tasks…')}
        </p>
      )}
      <ul>
        {steps.map((step) => {
          const link = linked ? links.get(step.id) : undefined
          const legacyDone = tasks.legacyDone(step.id)
          const label =
            tasks.creating === step.id
              ? t('Checking task creation…')
              : legacyDone
                ? t('Task created')
                : link?.deleted
                  ? t('Recreate task')
                  : link
                    ? t('Open task|personalTasks')
                    : t('Create task')

          return (
            <li key={step.id} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 text-[13px] text-main">
                {step.text}
                {step.quote && (
                  <span className="block text-[12px] text-secondary">{step.quote}</span>
                )}
              </span>
              <Button
                size="xs"
                variant="ghost"
                aria-label={`${label}: ${[step.text, step.quote].filter(Boolean).join(' ')}`}
                disabled={blocked || legacyDone || Boolean(link && !link.deleted && !onOpenTask)}
                onClick={() => {
                  if (link?.deleted) setRecreate({ stepId: step.id, taskId: link.taskId })
                  else if (link) onOpenTask?.(link.taskId)
                  else void create(step)
                }}
              >
                {!link && !legacyDone && <ListPlus className="size-3.5" aria-hidden />}
                {label}
              </Button>
            </li>
          )
        })}
      </ul>
      <ConfirmDialog
        open={Boolean(stepToRecreate)}
        title={t('Recreate task?')}
        description={t('The task for this next step was deleted. Create a new one?')}
        confirmLabel={t('Recreate task')}
        onClose={() => setRecreate(undefined)}
        onConfirm={() => {
          if (stepToRecreate && recreate && !blocked) return create(stepToRecreate, recreate.taskId)
        }}
      />
    </section>
  )
}
