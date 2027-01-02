import clsx from 'clsx'
import { Lock } from 'lucide-react'
import { useId } from 'react'

import { LINEAR_TASK_REQUEST_MAX } from '../../../shared/mexerica/linear-task.ts'
import { fieldClass } from '../../components/ui/input-group.tsx'
import { AppSelect } from '../../components/ui/select.tsx'
import { Switch } from '../../components/ui/Switch.tsx'
import { t } from '../../i18n/index.ts'

import type { LinearTaskOption } from '../../../shared/mexerica/linear-task.ts'
import type { LinearTaskFields } from './use-linear-task-flow.ts'
import type { ReactNode } from 'react'

const NEAR_LIMIT = LINEAR_TASK_REQUEST_MAX - 300

type Props = {
  identifier: string
  fields: LinearTaskFields
  projects: LinearTaskOption[]
  bots: LinearTaskOption[]
  disabled: boolean
  onEdit: (change: Partial<LinearTaskFields>) => void
  onSubmit: () => void
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[12.5px] font-medium text-secondary">
        {label}
      </label>
      {children}
    </div>
  )
}

const choices = (options: LinearTaskOption[]) =>
  options.map((option) => ({ value: option.id, label: option.name }))

/** The request, where it runs, who sees it and what happens to the issue, before anything is written. */
export function LinearTaskForm({
  identifier,
  fields,
  projects,
  bots,
  disabled,
  onEdit,
  onSubmit,
}: Props) {
  const id = useId()
  const length = fields.request.length
  const tooLong = length > LINEAR_TASK_REQUEST_MAX

  return (
    <div className="flex flex-col gap-4">
      <Field label={t('What should the Bot do?')} id={`${id}-request`}>
        <textarea
          id={`${id}-request`}
          className={clsx(fieldClass, 'min-h-24 resize-y py-2', tooLong && 'border-status-danger')}
          value={fields.request}
          disabled={disabled}
          aria-invalid={tooLong || undefined}
          aria-describedby={`${id}-hint`}
          onChange={(event) => onEdit({ request: event.currentTarget.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            if (!event.metaKey && !event.ctrlKey) return
            event.preventDefault()
            onSubmit()
          }}
        />
        <p id={`${id}-hint`} className="flex gap-2 text-[12px] text-tertiary">
          <span className="min-w-0 flex-1">
            {t('The Bot also gets {identifier} and reads the rest in Linear.', { identifier })}
          </span>
          {length >= NEAR_LIMIT && (
            <span
              role={tooLong ? 'alert' : undefined}
              className={clsx('shrink-0 tabular-nums', tooLong && 'text-status-danger')}
            >
              {t('{count} of {max}', { count: length, max: LINEAR_TASK_REQUEST_MAX })}
            </span>
          )}
        </p>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Project')} id={`${id}-project`}>
          <AppSelect
            id={`${id}-project`}
            value={fields.projectId}
            options={choices(projects)}
            disabled={disabled}
            onValueChange={(projectId) => onEdit({ projectId })}
          />
        </Field>
        <Field label={t('Bot')} id={`${id}-bot`}>
          <AppSelect
            id={`${id}-bot`}
            value={fields.botId}
            options={choices(bots)}
            disabled={disabled}
            onValueChange={(botId) => onEdit({ botId })}
          />
        </Field>
      </div>
      <div className="flex items-start gap-2.5 rounded-lg bg-surface-sunken px-3 py-2.5">
        <Lock aria-hidden size={16} className="mt-0.5 shrink-0 text-tertiary" />
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-main">{t('Only you')}</p>
          <p className="text-[12px] text-secondary">
            {t('Only you see this Task and its messages. Nothing from it is copied to Linear.')}
          </p>
        </div>
      </div>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-main">{t('Move the issue when the Task starts')}</p>
          <p className="text-[12px] text-tertiary">
            {fields.moveIssue
              ? t(
                  'Moves {identifier} to the first in-progress state and assigns it to you if nobody has it. Nothing is commented.',
                  { identifier },
                )
              : t('The issue stays as it is in Linear.')}
          </p>
        </div>
        <Switch
          checked={fields.moveIssue}
          disabled={disabled}
          label={t('Move the issue when the Task starts')}
          onChange={(moveIssue) => onEdit({ moveIssue })}
        />
      </div>
    </div>
  )
}
