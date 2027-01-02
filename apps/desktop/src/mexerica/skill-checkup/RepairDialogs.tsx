// The repairs of Analyze all. Each one shows what will change, and only the button in it changes it.
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { heldForApproval } from '../skill-approval/contract'
import { Places } from '../skill-verdict/Places'
import { skillProblemText } from '../skill-problem'
import { useSkillRun } from '../use-skill-run'

import { problemText } from './problems'

import type { SkillScope, TeamSkillSummary } from '../../api'
import type { Row } from './problems'
import type { ReactNode } from 'react'

type DialogProps = {
  teamId: string
  scope: SkillScope
  row: Row
  onClose: () => void
  /** Reloads the page and the analysis; the pane of `name`, when it is still there. */
  onDone: (name: string | null) => void
}

function RepairModal({
  title,
  pending,
  onClose,
  action,
  children,
}: {
  title: string
  pending: boolean
  onClose: () => void
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <Modal
      open
      title={title}
      width={520}
      closeOnBackdrop={false}
      onClose={() => {
        if (!pending) onClose()
      }}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-4">
          {pending && <Loader2 className="me-auto h-3.5 w-3.5 animate-spin" strokeWidth={2} />}
          <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={onClose}>
            {action ? t('Cancel') : t('Close')}
          </Button>
          {action}
        </div>
      }
    >
      <div className="space-y-3 px-5 py-4 text-[13px] text-main">{children}</div>
    </Modal>
  )
}

function saidSaved(saved: unknown) {
  if (heldForApproval(saved))
    toast.success(
      t('Sent for approval'),
      t('The approved version keeps working until an administrator approves this one.'),
    )
  else toast.success(t('Saved'))
}

/** Shows the passage; `removable` also offers to take every one of them out. */
export function PassageDialog({
  teamId,
  scope,
  row: { name, problem },
  removable,
  onClose,
  onDone,
}: DialogProps & { removable: boolean }) {
  const { pending, run } = useSkillRun()
  const target = { name, code: problem.code, path: problem.path ?? '' }
  const found = useQuery({
    queryKey: ['team', teamId, 'mexerica-skill-passages', scope, target] as const,
    queryFn: () => window.api.mexericaSkillPassages(teamId, scope, target),
    enabled: removable,
    retry: false,
    gcTime: 0,
  })
  const failure = found.error ? parseAtlasError(found.error).code : undefined
  const shown = found.data?.passages ?? [{ line: problem.line, text: problem.text }]
  const remove = (digest: string) =>
    run(t('Could not save'), async () => {
      saidSaved(await window.api.mexericaSkillRemovePassages(teamId, scope, { ...target, digest }))
      onDone(name)
    })

  return (
    <RepairModal
      title={name}
      pending={pending || (removable && found.isPending)}
      onClose={onClose}
      action={
        found.data && (
          <Button
            type="button"
            size="sm"
            disabled={pending}
            onClick={() => void remove(found.data.digest)}
          >
            {t('Take out this passage')}
          </Button>
        )
      }
    >
      <p>{problemText(problem)}</p>
      <Places notes={shown.map((place) => ({ ...place, code: problem.code, path: target.path }))} />
      {found.data && (
        <p className="text-[12px] text-secondary">
          {t('Only this is taken out. The rest of the skill stays as it is.')}
        </p>
      )}
      {found.isError && (
        <p className="text-[12px] text-secondary">
          {failure === 'skill_passage_not_removable'
            ? t('This passage is part of something bigger. Edit the file to take it out.')
            : skillProblemText(failure)}
        </p>
      )}
    </RepairModal>
  )
}

export function DescribeDialog({ teamId, scope, row: { name }, onClose, onDone }: DialogProps) {
  const { pending, run } = useSkillRun()
  const [text, setText] = useState('')
  const save = () =>
    run(t('Could not save'), async () => {
      saidSaved(await window.api.mexericaSkillDescribe(teamId, scope, name, text.trim()))
      onDone(name)
    })

  return (
    <RepairModal
      title={name}
      pending={pending}
      onClose={onClose}
      action={
        <Button
          type="button"
          size="sm"
          disabled={pending || !text.trim()}
          onClick={() => void save()}
        >
          {t('Save')}
        </Button>
      }
    >
      <label className="block">
        <span className="mb-1.5 block">{t('When should the Agent use this skill?')}</span>
        <textarea
          className={`${fieldClass} min-h-20 py-2`}
          value={text}
          maxLength={1000}
          disabled={pending}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
    </RepairModal>
  )
}

export function TwinDialog({
  teamId,
  scope,
  row: { name, problem },
  skills,
  onClose,
  onDone,
}: DialogProps & { skills: readonly TeamSkillSummary[] }) {
  const { pending, run } = useSkillRun()
  const both = [name, problem.other ?? '']
  const [kept, setKept] = useState<string | null>(null)
  const gone = kept && both.find((one) => one !== kept)
  const remove = (left: string, staying: string) =>
    run(t('Delete failed'), async () => {
      await api.teamSkillsDeleteSkill(teamId, left, scope)
      toast.success(t('Skill deleted'), left)
      onDone(staying)
    })

  return (
    <RepairModal
      title={t('Which one do you want to keep?')}
      pending={pending}
      onClose={onClose}
      action={
        <Button
          type="button"
          size="sm"
          variant="destructive"
          disabled={pending || !gone}
          onClick={() => gone && void remove(gone, kept)}
        >
          {gone ? t('Delete {name}', { name: gone }) : t('Delete the other one')}
        </Button>
      }
    >
      <RadioGroup
        value={kept}
        onValueChange={(value) => setKept(value!)}
        aria-label={t('Which one do you want to keep?')}
        className="space-y-2"
      >
        {both.map((one) => (
          <label
            key={one}
            className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line-control px-3 py-2.5 hover:bg-state-hover"
          >
            <Radio.Root
              value={one}
              disabled={pending}
              className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-line-control data-[checked]:border-action-primary"
            >
              <Radio.Indicator className="h-2 w-2 rounded-full bg-action-primary" />
            </Radio.Root>
            <span className="min-w-0">
              <span className="block font-medium">{one}</span>
              <span className="mt-0.5 block text-[12px] text-secondary">
                {skills.find((skill) => skill.name === one)?.description ?? t('No description')}
              </span>
            </span>
          </label>
        ))}
      </RadioGroup>
      <p className="text-[12px] text-secondary">
        {t('The other one is deleted, with its files. Their texts are not joined.')}
      </p>
    </RepairModal>
  )
}
