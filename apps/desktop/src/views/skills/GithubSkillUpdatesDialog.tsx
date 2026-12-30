import { Loader2, RefreshCw } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { ModalBody, ModalEmpty, ModalFooter } from '../../mexerica/dialog/ModalLayout'
import { skillProblemText } from '../../mexerica/skill-problem'
import { useSkillRun } from '../../mexerica/use-skill-run'

import {
  canUpdate,
  changedFileRows,
  defaultUpdateSelection,
  editedSelected,
  MAX_UPDATE_NAMES,
  needsInstructionReview,
  reviewedCommits,
  reviewedSnapshots,
  updateStatusText,
} from './githubSkillUpdates'

import type { GithubSkillUpdate, SkillScope } from '../../api'

function UpdateRow({
  update,
  checked,
  full,
  onChange,
  onReview,
}: {
  update: GithubSkillUpdate
  checked: boolean
  /** The selection is at the per-request limit; only picked rows stay toggleable. */
  full: boolean
  onChange: (checked: boolean) => void
  onReview: () => void
}) {
  const files = changedFileRows(update.changes)
  const individual = needsInstructionReview(update)

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-1.5">
      <label className="flex min-w-0 flex-1 items-start gap-2">
        <Checkbox
          className="mt-0.5"
          disabled={individual || !canUpdate(update) || (full && !checked)}
          checked={canUpdate(update) && checked}
          onCheckedChange={onChange}
        />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[12.5px]">{update.name}</span>
          <span className="truncate text-[11px] text-tertiary">
            {update.repo}
            {update.ref ? ` @ ${update.ref}` : ''} · {update.installedCommit.slice(0, 7)}
            {update.latestCommit && update.status === 'update_available'
              ? ` → ${update.latestCommit.slice(0, 7)}`
              : ''}
          </span>
          {!update.problem && (
            <span className="truncate text-[11px] text-secondary" title={files.join('\n')}>
              {updateStatusText(update)}
            </span>
          )}
          {canUpdate(update) && !!update.executables?.length && (
            <span className="text-[11px] text-status-warning">
              {t('This version brings scripts. Nothing runs when it is installed.')}
            </span>
          )}
          {update.edited && (
            <span className="text-[11px] text-status-warning">
              {individual ? t('Open this skill to review your edits.') : t('Edited in Nuphos')}
            </span>
          )}
          {update.problem && (
            <span className="text-[11px] text-status-danger">
              {skillProblemText(update.problem.code, true)}
            </span>
          )}
        </span>
      </label>
      {individual && (
        <Button type="button" size="sm" variant="secondary" onClick={onReview}>
          {t('Review skill update')}
        </Button>
      )}
    </div>
  )
}

function UpdatesBody({
  updates,
  pending,
  selected,
  overwrite,
  confirmed,
  onConfirm,
  onToggle,
  onReview,
}: {
  updates: GithubSkillUpdate[] | null
  pending: boolean
  selected: string[]
  overwrite: string[]
  confirmed: boolean
  onConfirm: (confirmed: boolean) => void
  onToggle: (name: string, checked: boolean) => void
  onReview: (name: string) => void
}) {
  const updatable = updates?.some(canUpdate) ?? false

  return (
    <ModalBody>
      {!updates && pending && (
        <div className="py-2 text-[12.5px] text-tertiary">{t('Checking for updates...')}</div>
      )}
      {updates?.length === 0 && (
        <ModalEmpty title={t('No skills from GitHub')}>
          {t('No skills installed from GitHub in this scope')}
        </ModalEmpty>
      )}
      {updates && updates.length > 0 && !updatable && (
        <p role="status" className="pb-2 text-[12.5px] text-secondary">
          {t('Every skill installed from GitHub is up to date.')}
        </p>
      )}
      {updates?.map((update) => (
        <UpdateRow
          key={update.name}
          update={update}
          checked={selected.includes(update.name)}
          full={selected.length >= MAX_UPDATE_NAMES}
          onChange={(checked) => onToggle(update.name, checked)}
          onReview={() => onReview(update.name)}
        />
      ))}
      {selected.length >= MAX_UPDATE_NAMES && (
        <div className="py-1 text-[12px] text-tertiary">
          {t('Up to {count} skills can be updated at once.', {
            count: String(MAX_UPDATE_NAMES),
          })}
        </div>
      )}
      {overwrite.length > 0 && (
        <label className="mt-2 flex items-start gap-2 rounded-md border border-line-control px-3 py-2 text-[12.5px]">
          <Checkbox className="mt-0.5" checked={confirmed} onCheckedChange={onConfirm} />
          <span>
            {t('Replace the edits made in Nuphos to {names}', { names: overwrite.join(', ') })}
          </span>
        </label>
      )}
    </ModalBody>
  )
}

/** Checks the skills installed from GitHub against their sources and applies picked updates.
 *  Skills edited in Nuphos start unpicked and need an explicit confirmation to overwrite. */
export function GithubSkillUpdatesDialog({
  teamId,
  scope,
  disabled,
  onUpdated,
  onReview,
}: {
  teamId: string
  scope: SkillScope
  disabled: boolean
  onUpdated: () => void
  onReview: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [updates, setUpdates] = useState<GithubSkillUpdate[] | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [confirmed, setConfirmed] = useState(false)
  const { pending, run } = useSkillRun(() => {
    setUpdates(null)
    setSelected([])
    setConfirmed(false)
  })
  const overwrite = updates ? editedSelected(updates, selected) : []
  const updatable = updates?.some(canUpdate) ?? false

  const check = () =>
    run(t('Could not check for updates'), async () => {
      const result = await api.teamSkillsGithubUpdates(teamId, scope)

      setUpdates(result.updates)
      setSelected(defaultUpdateSelection(result.updates))
      setConfirmed(false)
    })

  const apply = () =>
    run(
      t('Could not update the skills'),
      async () => {
        const commits = reviewedCommits(updates ?? [], selected)
        const { updated } = await api.teamSkillsGithubUpdate(
          teamId,
          {
            names: Object.keys(commits),
            overwriteEdited: overwrite,
            commits,
            reviewed: reviewedSnapshots(updates ?? [], Object.keys(commits)),
          },
          scope,
        )

        toast.success(
          updated.some((item) => item.pendingApproval)
            ? t('Changes sent for approval')
            : updated.length === 1
              ? t('Updated {name}', { name: updated[0]?.name ?? '' })
              : t('Updated {count} skills', { count: String(updated.length) }),
        )
        setOpen(false)
        onUpdated()
      },
      true,
    )

  const toggle = (name: string, checked: boolean) => {
    setSelected((names) => names.filter((n) => n !== name).concat(checked ? [name] : []))
    setConfirmed(false)
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setUpdates(null)
          setOpen(true)
          void check()
        }}
        className="h-7 px-2 flex items-center gap-1.5 rounded-md text-[12px] text-secondary hover:text-main hover:bg-state-hover disabled:text-tertiary"
        title={t('Check skills installed from GitHub for updates')}
      >
        <RefreshCw className="w-3.5 h-3.5" strokeWidth={2} />
        <span>{t('Check for updates')}</span>
      </button>
      <Modal
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={t('Skill updates')}
        width={520}
        closeOnBackdrop={false}
        footer={
          <ModalFooter
            status={
              pending ? (
                <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
              ) : undefined
            }
          >
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              {updatable ? t('Cancel') : t('Close')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={
                pending ||
                (!!updates && (selected.length === 0 || (overwrite.length > 0 && !confirmed)))
              }
              onClick={() => void (updates ? apply() : check())}
            >
              {updates ? t('Update') : t('Check for updates')}
            </Button>
          </ModalFooter>
        }
      >
        <UpdatesBody
          updates={updates}
          pending={pending}
          selected={selected}
          overwrite={overwrite}
          confirmed={confirmed}
          onConfirm={setConfirmed}
          onToggle={toggle}
          onReview={(name) => {
            setOpen(false)
            onReview(name)
          }}
        />
      </Modal>
    </>
  )
}
