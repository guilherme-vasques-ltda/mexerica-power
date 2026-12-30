import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { runDateLabel } from './labels'
import { repairPhase, repairPhaseText } from './repair'

import type { RepairDecision, WorkflowRepair, WorkflowRepairStep, WorkflowRunStatus } from './model'

const dated = (iso: string | null) => (iso && runDateLabel(iso)) || null

function beforeText(preview: NonNullable<WorkflowRepairStep['preview']>): string {
  const parts = [t('Off|automation')]

  if (preview.failures > 0)
    parts.push(t('Failed runs in a row: {count}', { count: preview.failures }))
  const good = dated(preview.lastGoodRunAt)

  if (good) parts.push(t('Last run that worked: {date}', { date: good }))

  return parts.join(' · ')
}

/** The story of one change, top to bottom: before, approval, proof and undo. */
function RepairFacts({ step }: { step: WorkflowRepairStep }) {
  const { preview } = step
  const waiting = step.phase === 'awaiting'
  const rows = [
    [t('Automation'), preview?.name],
    [t('Before'), preview && beforeText(preview)],
    [t('After you approve'), waiting && t('On, with the failure count back to zero')],
    [t('Approved'), dated(step.approvedAt)],
    [t('Proof'), step.phase === 'confirmed' && dated(step.proofAt)],
    [t('Failed again'), step.phase === 'broken' && dated(step.proofAt)],
    [t('Undone'), dated(step.undoneAt)],
  ].flatMap(([label, value]) => (label && value ? [{ label, value }] : []))

  if (rows.length === 0) return null

  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[12.5px]">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-tertiary">{row.label}</dt>
          <dd className="break-words text-main">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

const CHOICE_ORDER: readonly RepairDecision[] = ['approve', 'undo', 'reject', 'keep']

function choiceLabel(choice: RepairDecision): string {
  switch (choice) {
    case 'approve':
      return t('Turn on|automation')
    case 'reject':
      return t('Leave off')
    case 'undo':
      return t('Turn off again')
    case 'keep':
      return t('Leave on')
  }
}

/** What a repair changed or would change, and the owner's answers. */
export function RepairPanel({
  repair,
  status,
  busy,
  onDecide,
}: {
  repair: WorkflowRepair
  status: WorkflowRunStatus
  busy: boolean
  onDecide: (decision: RepairDecision, version?: number) => void
}) {
  const step = repair.steps.at(-1)
  const phase = step && repairPhase(step, status)

  if (!step || !phase) return null
  const waitsForOther = !repair.mine && status === 'waiting_approval'
  const choices = CHOICE_ORDER.filter((choice) => repair.choices.includes(choice))

  return (
    <div className="space-y-2.5 rounded-lg border border-line-control px-3 py-2.5">
      <RepairFacts step={step} />
      <p role="status" className="text-[12.5px] leading-relaxed text-secondary">
        {waitsForOther
          ? t('Waiting for the owner of the automation to decide.')
          : repairPhaseText(phase)}
      </p>
      {choices.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {choices.map((choice, index) => (
            <Button
              key={choice}
              size="sm"
              variant={index === 0 ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={() => onDecide(choice, step.preview?.version)}
            >
              {choiceLabel(choice)}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
