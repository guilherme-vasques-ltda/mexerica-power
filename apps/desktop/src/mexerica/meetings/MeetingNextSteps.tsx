import { ListPlus } from 'lucide-react'
import { useMemo, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { usePersonalTasksCapability } from '../personal-tasks/client'

import { meetingSteps } from './meetingSteps'
import { useMeetingTasks } from './meetingTasks'

import type { NoteFields, NotesScope } from '../personal-notes/contract'
import type { MeetingLink } from '../personal-tasks/contract'

type StepNote = Pick<NoteFields, 'title' | 'body'>

function actionLabel(creating: boolean, legacyDone: boolean, link?: MeetingLink) {
  if (creating) return t('Checking task creation…')
  if (legacyDone) return t('Task created')
  if (link?.deleted) return t('Recreate task')

  return link ? t('Open task|personalTasks') : t('Create task')
}

/** The steps stay in the note; the person decides which ones become tasks. */
export function MeetingNextSteps({
  scope,
  id,
  draft,
  disabled,
  saveNote,
  onOpenTask,
}: {
  scope: NotesScope
  id: string
  draft: StepNote
  disabled: boolean
  saveNote: () => Promise<StepNote | undefined>
  onOpenTask?: (taskId: string) => void
}) {
  const steps = useMemo(() => meetingSteps(draft.body, t('Next steps')), [draft.body])
  const canCheck = steps.length > 0 && Boolean(scope.server && scope.teamId && scope.userId)
  const access = usePersonalTasksCapability(scope, canCheck)
  const linked = access.data?.features.has('meetingTasks') ?? false
  const tasks = useMeetingTasks(scope, id, canCheck && linked && !access.isError)
  const links = useMemo(
    () => new Map(tasks.links.data?.map((link) => [link.stepId, link])),
    [tasks.links.data],
  )
  const [recreate, setRecreate] = useState<{ stepId: string; taskId: string }>()

  if (!canCheck || (access.data === null && !access.isError)) return null
  const taskRead = linked && !access.isError ? tasks.links : access
  const blocked =
    disabled || access.isFetching || taskRead.isError || !taskRead.data || Boolean(tasks.creating)
  const stepToRecreate = steps.find((step) => step.id === recreate?.stepId)
  const create = ({ id: stepId, text, quote }: (typeof steps)[number], replaceTaskId?: string) =>
    tasks.create({
      stepId,
      prepare: async () => {
        const saved = await saveNote()

        if (!saved) return
        const current = meetingSteps(saved.body, t('Next steps')).find((step) => step.id === stepId)

        if (current?.text !== text || current.quote !== quote) {
          toast.error(t('The next step changed. Check the note and try again.'))

          return
        }

        return {
          title: current.text.slice(0, 300),
          notes: [saved.title, current.quote].filter(Boolean).join('\n').slice(0, 2_000),
        }
      },
      replaceTaskId,
    })

  return (
    <section aria-label={t('Next steps')} className="rounded-md border border-main px-3 py-2">
      <h3 className="py-1 text-[12.5px] font-semibold text-main">{t('Next steps')}</h3>
      {taskRead.isError && (
        <div className="flex items-center gap-2 text-[12.5px] text-secondary">
          <span role="status">{t('Could not check meeting tasks')}</span>
          <Button
            size="xs"
            variant="secondary"
            disabled={disabled || taskRead.isFetching}
            onClick={() => void taskRead.refetch()}
          >
            {t('Try again')}
          </Button>
        </div>
      )}
      {taskRead.isPending && (
        <p role="status" className="text-[12.5px] text-secondary">
          {t('Loading my tasks…')}
        </p>
      )}
      <ul>
        {steps.map((step) => {
          const link = linked ? links.get(step.id) : undefined
          const legacyDone = tasks.legacyDone(step.id)
          const label = actionLabel(tasks.creating === step.id, legacyDone, link)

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
