// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { Pocket, PocketActions } from '../pocket/Pocket'

import { heldText } from './auto-rule'
import { stopsForGood } from './model'

import type { Destination, Plan, PluginOp, StepInput } from './contract'

export function PlanApproval({
  plan,
  steps,
  setSteps,
  destinations,
  busy,
  stale,
  dirty,
  valid,
  run,
}: {
  plan: Plan
  steps: StepInput[]
  setSteps: (next: StepInput[]) => void
  destinations: Destination[]
  busy: boolean
  stale: boolean
  dirty: boolean
  valid: boolean
  run: (op: PluginOp) => void
}) {
  const permanent =
    plan.action === 'stop' &&
    steps.some((step) =>
      stopsForGood(destinations.find((destination) => destination.id === step.destination)),
    )
  const external = steps.some((step) => step.destination !== 'local')
  const confirmLabel = permanent
    ? t('Terminate permanently')
    : plan.action === 'stop'
      ? t('Confirm interruption')
      : external
        ? t('Confirm plan and send')
        : t('Start in Mexerica')

  return (
    <Pocket>
      <div className="flex flex-col gap-3">
        {!plan.action && (
          <div className="flex flex-wrap gap-3 text-sm text-secondary">
            {steps.length < 6 && (
              <button
                disabled={busy}
                onClick={() =>
                  setSteps([...steps, { destination: 'local', prompt: '', result: false }])
                }
              >
                + {steps.length === 1 ? t('Split into steps') : t('Add step')}
              </button>
            )}
            {steps.length > 1 && (
              <button disabled={busy} onClick={() => setSteps(steps.slice(0, -1))}>
                {t('Remove last step')}
              </button>
            )}
          </div>
        )}
        {external && (
          <p className="text-[13px] text-secondary">
            {t(
              'Each service receives only the instructions shown for its step. People with access there may see them. External work may consume paid credits. Local changes are not automatically available remotely.',
            )}
          </p>
        )}
        {plan.action === 'stop' && (
          <p className="text-[13px] text-secondary">
            {permanent
              ? t('This permanently terminates the Devin session. It cannot be resumed.')
              : t('Only the current work is interrupted; the service keeps its history.')}
          </p>
        )}
        {!valid && (
          <p role="alert" id={`${plan.id}-why`}>
            {t('Review the instructions and choose an authorized destination before confirming.')}
          </p>
        )}
      </div>
      <PocketActions>
        {dirty ? (
          <Button
            size="sm"
            disabled={busy || stale || !valid}
            onClick={() => run({ kind: 'revise', id: plan.id, revision: plan.revision, steps })}
          >
            {t('Save changes to review')}
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={busy || stale || !valid}
            aria-describedby={valid ? undefined : `${plan.id}-why`}
            onClick={() => run({ kind: 'confirm', id: plan.id, revision: plan.revision })}
          >
            {confirmLabel}
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => run({ kind: 'cancel', id: plan.id, revision: plan.revision })}
        >
          {t('Cancel plan')}
        </Button>
      </PocketActions>
    </Pocket>
  )
}

function planTitle(plan: Plan) {
  if (plan.state !== 'draft') return t('Development plan')
  if (plan.action === 'stop') return t('Confirm interruption')
  if (plan.action === 'followUp') return t('Review follow-up')

  return t('Review the plan')
}

export function PlanHeader({
  plan,
  busy,
  run,
  titled = true,
}: {
  plan: Plan
  busy: boolean
  run: (op: PluginOp) => void
  titled?: boolean
}) {
  return (
    <>
      <header className="flex items-start justify-between gap-4">
        <div>
          {titled && <h3 className="text-base font-semibold">{planTitle(plan)}</h3>}
          {plan.state === 'draft' && (
            <p className="plugin-preview-badge">{t('Preview: nothing was sent')}</p>
          )}
          <p className="text-sm text-secondary">
            {plan.project} · {t('Mexerica coordinates the work and the final response.')}
          </p>
        </div>
        {plan.state === 'active' && (
          <button
            className="plugin-button"
            disabled={busy}
            onClick={() => run({ kind: 'refresh', id: plan.id })}
          >
            {t('Refresh')}
          </button>
        )}
      </header>
      <RuleNote plan={plan} />
      {plan.action && (
        <p className="text-sm text-secondary">
          {t('Target task')}: {plan.steps[0]?.remote?.id ?? '—'}
        </p>
      )}
    </>
  )
}

/** A plan the connection's rule sent, or the reason a connection with the rule still asked. */
export function RuleNote({ plan }: { plan: Plan }) {
  if (plan.sentByRule)
    return (
      <p className="text-sm text-secondary">
        {t('Sent by the rule you set on this connection, without asking you.')}
      </p>
    )
  const held = plan.state === 'draft' ? heldText(plan.heldBy) : undefined

  return held ? <p className="text-sm text-secondary">{held}</p> : null
}
