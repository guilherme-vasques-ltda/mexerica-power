import { Loader2, Play } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal.tsx'
import { Button } from '../../components/ui/button.tsx'
import { AppSelect } from '../../components/ui/select.tsx'
import { t } from '../../i18n/index.ts'
import { openOnLinear } from '../../views/openOnLinear.ts'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout.tsx'

import { LinearTaskForm } from './LinearTaskForm.tsx'
import { useLinearTaskFlow } from './use-linear-task-flow.ts'
import { useLinearTask } from './use-linear-task.ts'

import type { LinearTaskStep } from './use-linear-task-flow.ts'
import type { ReactNode } from 'react'

type Props = {
  teamId: string
  bindingId: string
  identifier: string
  title: string
  url: string
  onOpenTask: (sessionId: string) => void
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <div className="h-24 animate-pulse rounded-md bg-surface-muted" />
      <div className="grid grid-cols-2 gap-3">
        <div className="h-9 animate-pulse rounded-md bg-surface-muted" />
        <div className="h-9 animate-pulse rounded-md bg-surface-muted" />
      </div>
      <div className="h-14 animate-pulse rounded-lg bg-surface-muted" />
    </div>
  )
}

function AccountPicker({
  task,
  flow,
}: {
  task: ReturnType<typeof useLinearTask>
  flow: ReturnType<typeof useLinearTaskFlow>
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-[12.5px] font-medium text-secondary">{t('Linear account')}</span>
      <AppSelect
        className="min-w-0 flex-1"
        size="sm"
        ariaLabel={t('Linear account')}
        value={flow.accountId}
        disabled={task.checking || task.sending}
        options={task.accounts.map((account) => ({ value: account.id, label: account.name }))}
        onValueChange={(accountId) => void flow.check(accountId)}
      />
    </div>
  )
}

function emptyDraft(step: LinearTaskStep): { title: string; text: string } | null {
  if (step.kind === 'no-account')
    return {
      title: t('Connect your own Linear account'),
      text: t(
        'A Task from an issue uses your own Linear account. The team account cannot start one.',
      ),
    }
  if (step.kind === 'existing')
    return {
      title: t('This issue already has a Task'),
      text: t('Only you see it. Open it to pick up where it stopped.'),
    }
  if (step.kind === 'unsure')
    return {
      title: t('The Task started'),
      text: t(
        'We could not confirm the change in Linear. Check the issue there before trying anything again.',
      ),
    }
  if (step.kind !== 'draft') return null
  if (step.preview.projects.length === 0)
    return {
      title: t('No Project to work in'),
      text: t('Create a Project or ask to join one, then check again.'),
    }
  if (step.preview.bots.length === 0)
    return {
      title: t('No Bot can take this Task'),
      text: t('Only your own Bots that can work in a Project appear here.'),
    }

  return null
}

function primaryAction(
  flow: ReturnType<typeof useLinearTaskFlow>,
  busy: boolean,
  done: boolean,
  openTask: (sessionId: string) => void,
): ReactNode {
  const { step } = flow

  if (step.kind === 'existing' || step.kind === 'unsure') {
    const { sessionId } = step

    return (
      <Button size="sm" onClick={() => openTask(sessionId)}>
        {t('Open task')}
      </Button>
    )
  }
  if (step.kind === 'stopped' && step.check)
    return (
      <Button size="sm" disabled={busy} onClick={() => void flow.check(flow.accountId)}>
        {t('Check again')}
      </Button>
    )
  if (done) return null

  return (
    <Button size="sm" disabled={!flow.ready || busy} onClick={() => void flow.start()}>
      {t('Start task')}
    </Button>
  )
}

function taskStatus(busy: boolean, sending: boolean, problem: string | null): ReactNode {
  if (busy)
    return (
      <span role="status" className="flex items-center gap-2">
        <Loader2 aria-hidden className="size-3.5 animate-spin" />
        {sending ? t('Starting…') : t('Checking…')}
      </span>
    )
  if (!problem) return undefined

  return (
    <span role="alert" className="text-status-danger">
      {problem}
    </span>
  )
}

/** "Start task" on a Linear issue: checks first, shows what will happen, and writes only on confirm. */
export function LinearTaskAction({ teamId, bindingId, identifier, title, url, onOpenTask }: Props) {
  const task = useLinearTask(teamId, bindingId, identifier)
  const [open, setOpen] = useState(false)
  const openTask = (sessionId: string) => {
    setOpen(false)
    onOpenTask(sessionId)
  }
  const flow = useLinearTaskFlow(task, openTask)

  if (!task.available) return null
  const { step } = flow
  const empty = emptyDraft(step)
  const busy = task.checking || task.sending
  const done = empty !== null || step.kind === 'stopped'
  const primary = primaryAction(flow, busy, done, openTask)
  const status = taskStatus(busy, task.sending, flow.problem)
  let body: ReactNode = <Skeleton />

  if (empty) body = <ModalEmpty title={empty.title}>{empty.text}</ModalEmpty>
  else if (step.kind === 'stopped')
    body = (
      <p role="alert" className="py-4 text-[13px] text-status-danger">
        {step.text}
      </p>
    )
  else if (step.kind === 'draft')
    body = (
      <LinearTaskForm
        identifier={identifier}
        fields={flow.fields}
        projects={step.preview.projects}
        bots={step.preview.bots}
        disabled={task.sending}
        onEdit={flow.edit}
        onSubmit={() => void flow.start()}
      />
    )

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        disabled={task.loading}
        onClick={() => {
          flow.open()
          setOpen(true)
        }}
      >
        <Play aria-hidden size={14} />
        {t('Start task')}
      </Button>
      <Modal
        open={open}
        onClose={task.sending ? undefined : () => setOpen(false)}
        closeOnBackdrop={false}
        title={t('Start a private Task')}
        description={`${identifier} · ${title}`}
        width={520}
        footer={
          <ModalFooter status={status}>
            {step.kind === 'unsure' && (
              <Button variant="secondary" size="sm" onClick={() => openOnLinear(url)}>
                {t('Open in Linear')}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={task.sending}
              onClick={() => setOpen(false)}
            >
              {done ? t('Close') : t('Cancel')}
            </Button>
            {primary}
          </ModalFooter>
        }
      >
        <ModalBody className="flex flex-col gap-4">
          {task.accounts.length > 1 && step.kind !== 'unsure' && (
            <AccountPicker task={task} flow={flow} />
          )}
          {body}
        </ModalBody>
      </Modal>
    </>
  )
}
