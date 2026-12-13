import { CheckCircle2, Circle, ListChecks } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { useTaskPlan } from '../../lib/query/task-plan'

import { draftSteps } from './contract'

import type { PlanEdit, PlanScope, PlanView, TaskPlan } from './contract'

type Edit = (op: PlanEdit) => void

export function TaskPlanAction(ids: Omit<PlanScope, 'userId'>) {
  const userId = useCurrentUser()?.id

  return userId ? (
    <Action key={JSON.stringify([userId, ids.teamId, ids.sessionId])} {...ids} userId={userId} />
  ) : null
}

function Action(scope: PlanScope) {
  const { view, save } = useTaskPlan(scope)

  if (!view || (!view.owner && !view.plan)) return null

  return <PlanEditor view={view} save={save} />
}

function PlanEditor({
  view,
  save,
}: {
  view: PlanView
  save: ReturnType<typeof useTaskPlan>['save']
}) {
  const [open, setOpen] = useState(false)
  const revision = view.plan?.revision ?? 0

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <ListChecks className="size-3.5" />
        {t('Task plan')}
      </Button>
      {open && (
        <Modal
          open
          closeOnBackdrop={false}
          width={540}
          onClose={save.isPending ? undefined : () => setOpen(false)}
          title={t('Task plan')}
          description={t(
            'Anyone who can read the task can see this plan. No Bot runs when you approve it.',
          )}
        >
          <fieldset
            disabled={save.isPending}
            className="space-y-4 px-5 pb-5 pt-2 text-[13px] text-main"
          >
            <Contents
              key={revision}
              view={view}
              change={(op) => save.mutate({ ...op, revision })}
            />
          </fieldset>
        </Modal>
      )}
    </>
  )
}

function Draft({ plan, change, back }: { plan: TaskPlan | null; change: Edit; back: () => void }) {
  const [goal, setGoal] = useState(plan?.goal ?? '')
  const [text, setText] = useState(plan?.steps.map((step) => step.title).join('\n') ?? '')
  const steps = draftSteps(text)
  const submit = () => {
    if (steps.length > 20 || steps.some((item) => item.length > 300))
      return toast.error(t('Use up to 20 steps with 300 characters each.'))
    change({ action: 'draft', goal: goal.trim(), steps })
  }

  return (
    <>
      <label className="block space-y-1">
        {t('Expected result')}
        <input
          className={`${fieldClass} h-9 w-full px-3`}
          maxLength={300}
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
        />
      </label>
      <label className="block space-y-1">
        {t('Steps')}
        <textarea
          className={`${fieldClass} w-full resize-y p-2.5`}
          rows={6}
          value={text}
          placeholder={t('Write or paste one step per line.')}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <div className="flex justify-end gap-2">
        {plan && (
          <Button size="sm" variant="ghost" onClick={back}>
            {t('Cancel')}
          </Button>
        )}
        <Button size="sm" disabled={!goal.trim() || !steps.length} onClick={submit}>
          {t('Save')}
        </Button>
      </div>
    </>
  )
}

function statusLabel(status: TaskPlan['status']) {
  return {
    active: t('In progress'),
    paused: t('Paused'),
    proposed: t('Awaiting approval'),
    completed: t('Completed'),
    cancelled: t('Cancelled'),
  }[status]
}

function Steps({ plan }: { plan: TaskPlan }) {
  const done = plan.steps.filter((step) => step.accepted).length

  return (
    <>
      <div className="space-y-1">
        <p className="text-secondary" role="status">
          {statusLabel(plan.status)} · {done}/{plan.steps.length}
        </p>
        <p className="font-medium break-words">{plan.goal}</p>
      </div>
      <ol className="space-y-2">
        {plan.steps.map((step, index) => {
          const Icon = step.accepted ? CheckCircle2 : Circle
          const current = index === done && plan.status === 'active'

          return (
            <li
              key={index}
              aria-current={current ? 'step' : undefined}
              className="flex gap-2 rounded-lg border border-line-control p-2.5 aria-[current=step]:bg-surface-muted"
            >
              <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-secondary" />
              <div className="min-w-0 space-y-1 break-words">
                <p className="font-medium">
                  {index + 1}. {step.title}
                </p>
                {step.accepted && <span className="sr-only">{t('Done')}</span>}
                {step.evidence && (
                  <p className="whitespace-pre-wrap text-secondary">{step.evidence}</p>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </>
  )
}

function Evidence({ plan, owner, canSubmit, change }: PlanView & { change: Edit }) {
  const [text, setText] = useState('')
  const step = plan?.steps.find((s) => !s.accepted)

  if (!step || !canSubmit) return null
  if (step.evidence) {
    if (!owner) return <p className="text-secondary">{t('Awaiting approval')}</p>

    return (
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={() => change({ action: 'return' })}>
          {t('Request changes')}
        </Button>
        <Button size="sm" onClick={() => change({ action: 'accept' })}>
          {t('Accept step')}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <label className="block w-full space-y-1">
        {t('Evidence for {step}', { step: step.title })}
        <textarea
          className={`${fieldClass} w-full resize-y p-2.5`}
          rows={3}
          maxLength={1200}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <Button
        size="sm"
        disabled={!text.trim()}
        onClick={() => change({ action: 'submit', evidence: text.trim() })}
      >
        {t('Submit evidence')}
      </Button>
    </div>
  )
}

function Contents({ view, change }: { view: PlanView; change: Edit }) {
  const [editing, setEditing] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const { plan, owner } = view

  if (!plan || (editing && owner))
    return <Draft plan={plan} change={change} back={() => setEditing(false)} />

  return (
    <>
      <Steps plan={plan} />
      {plan.status === 'active' && <Evidence {...view} change={change} />}
      {owner && plan.status !== 'cancelled' && plan.status !== 'completed' && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-control pt-3">
          <Button size="sm" variant="ghost" className="mr-auto" onClick={() => setCancelling(true)}>
            {t('Cancel plan')}
          </Button>
          {plan.status === 'proposed' && (
            <>
              <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                {t('Edit')}
              </Button>
              <Button size="sm" onClick={() => change({ action: 'approve' })}>
                {t('Approve')}
              </Button>
            </>
          )}
          {plan.status === 'active' && (
            <Button size="sm" variant="secondary" onClick={() => change({ action: 'pause' })}>
              {t('Pause')}
            </Button>
          )}
          {plan.status === 'paused' && (
            <Button size="sm" onClick={() => change({ action: 'resume' })}>
              {t('Resume')}
            </Button>
          )}
        </div>
      )}
      {cancelling && (
        <AppAlertDialog
          open
          destructive
          title={t('Cancel this plan?')}
          description={t(
            'The plan and evidence will stay visible. You cannot resume a cancelled plan.',
          )}
          confirmLabel={t('Cancel plan')}
          onConfirm={() => change({ action: 'cancel' })}
          onClose={() => setCancelling(false)}
        />
      )}
    </>
  )
}
