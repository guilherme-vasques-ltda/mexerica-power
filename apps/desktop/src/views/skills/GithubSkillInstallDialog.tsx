import { GitBranch, Loader2 } from 'lucide-react'
import { useState } from 'react'

import { acceptedNames, canInstall, verdictOf } from '../../../shared/mexerica/skill-verdict.ts'
import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { formatBytes } from '../../grafana/format'
import { t } from '../../i18n'
import { skillProblemText } from '../../mexerica/skill-problem'
import { SkillVerdictCard } from '../../mexerica/skill-verdict/SkillVerdictCard'

import { installableNames, MAX_INSTALL_NAMES, previewSourceLabel } from './githubSkillInstall'
import { GithubSourceStep } from './GithubSourceStep'
import { SkillImportResults } from './SkillImportResults'

import type { SkillImportResult } from './SkillImportResults'
import type { GithubSkillPreview, SkillScope } from '../../api'

type DialogProps = {
  teamId: string
  scope: SkillScope
  disabled: boolean
  onInstalled: (name: string) => void
}

/** Paste a public GitHub source like `npx skills add` takes, pick the skills it
 *  offers, and install them into the store being viewed. */
export function GithubSkillInstallDialog({ teamId, scope, disabled, onInstalled }: DialogProps) {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState('')
  // Kept with the source text it was fetched for, so install never pairs it with later edits.
  const [preview, setPreview] = useState<(GithubSkillPreview & { source: string }) | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  // Several skills picked, and for some of them the person reads why before installing.
  const [confirming, setConfirming] = useState(false)
  // The install succeeded: what it installed, from where.
  const [installed, setInstalled] = useState<{ results: SkillImportResult[]; from: string } | null>(
    null,
  )

  const reset = () => {
    setPreview(null)
    setSelected([])
    setInstalled(null)
    setConfirming(false)
  }

  // In the preview's order and never past the per-install limit, so Select all stops there too.
  const choose = (from: GithubSkillPreview, next: ReadonlySet<string>) =>
    setSelected(
      from.skills
        .filter(canInstall)
        .map((skill) => skill.name)
        .filter((name) => next.has(name))
        .slice(0, MAX_INSTALL_NAMES),
    )

  const run = async (title: string, action: () => Promise<void>) => {
    setPending(true)
    try {
      await action()
    } catch (err) {
      toast.apiError(title, err, { safeDescription: skillProblemText })
    } finally {
      setPending(false)
    }
  }

  const find = () =>
    run(t('Failed to load skill'), async () => {
      const requested = source.trim()
      const result = await api.teamSkillsGithubPreview(teamId, requested, scope)

      setPreview({ ...result, source: requested })
      setSelected(installableNames(result))
    })

  const install = (from: GithubSkillPreview & { source: string }) =>
    run(t('Could not install the skills'), async () => {
      const { installed: skills } = await api.teamSkillsGithubInstall(
        teamId,
        {
          source: from.source,
          commitSha: from.commitSha,
          names: selected,
          accepted: acceptedNames(from.skills, selected),
        },
        scope,
      )

      // The backend installs every picked skill or none, so each row here is installed.
      setInstalled({
        from: previewSourceLabel(from),
        results: skills.map((skill) => ({
          id: skill.name,
          name: skill.name,
          status: 'imported',
          detail: `${t('{count} files', { count: String(skill.fileCount) })} · ${formatBytes(skill.totalBytes)}`,
        })),
      })
      if (skills[0]) onInstalled(skills[0].name)
    })

  const close = () => {
    if (!pending) setOpen(false)
  }
  const warned =
    preview?.skills.filter(
      (skill) => selected.includes(skill.name) && verdictOf(skill) === 'attention',
    ) ?? []
  // The person is looking at the reasons, so this click is their decision.
  const deciding = warned.length > 0 && (confirming || preview?.skills.length === 1)

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          reset()
          setOpen(true)
        }}
        className="h-7 px-2 flex items-center gap-1.5 rounded-md text-[12px] text-secondary hover:text-main hover:bg-state-hover disabled:text-tertiary"
        title={t('Install skills from a GitHub repository')}
      >
        <GitBranch className="w-3.5 h-3.5" strokeWidth={2} />
        <span>{t('Install from GitHub')}</span>
      </button>
      <Modal
        open={open}
        onClose={close}
        title={t('Install from GitHub')}
        description={t(
          'A public repository, folder or tree URL, e.g. owner/repo or owner/repo#ref.',
        )}
        width={560}
        closeOnBackdrop={false}
        footer={
          <div className="flex items-center justify-end gap-2 px-5 py-4">
            {pending && <Loader2 className="mr-auto h-3.5 w-3.5 animate-spin" strokeWidth={2} />}
            {installed ? (
              <Button type="button" size="sm" onClick={close}>
                {t('Done')}
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={confirming ? () => setConfirming(false) : close}
                >
                  {confirming ? t('Back') : t('Cancel')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={deciding ? 'secondary' : 'primary'}
                  disabled={pending || !preview || selected.length === 0}
                  onClick={() => {
                    if (warned.length > 0 && !deciding) setConfirming(true)
                    else if (preview) void install(preview)
                  }}
                >
                  {deciding ? t('Install anyway') : t('Install')}
                </Button>
              </>
            )}
          </div>
        }
      >
        <div className="px-5 py-4">
          {installed ? (
            <>
              <div className="mb-2 text-[11px] text-tertiary">{installed.from}</div>
              <SkillImportResults results={installed.results} />
            </>
          ) : confirming ? (
            <div className="flex flex-col gap-6">
              {warned.map((skill) => (
                <section key={skill.name}>
                  <div className="mb-2 text-[13px] font-medium text-main">{skill.name}</div>
                  <SkillVerdictCard teamId={teamId} skill={skill} />
                </section>
              ))}
            </div>
          ) : (
            <GithubSourceStep
              teamId={teamId}
              source={source}
              pending={pending}
              preview={preview}
              selected={selected}
              onSource={(value) => {
                setSource(value)
                reset()
              }}
              onFind={() => void find()}
              onChoose={(next) => preview && choose(preview, next)}
            />
          )}
        </div>
      </Modal>
    </>
  )
}
