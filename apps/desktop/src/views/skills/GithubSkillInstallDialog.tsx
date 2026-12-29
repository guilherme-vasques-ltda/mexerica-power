import { GitBranch, Loader2 } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { formatBytes } from '../../grafana/format'
import { t } from '../../i18n'
import { skillProblemText } from '../../mexerica/skill-problem'
import { GithubSkillSourceStep } from '../../mexerica/team-skills/GithubSkillSourceStep'
import {
  parsePastedSkillRequest,
  requestedSkill,
} from '../../mexerica/team-skills/pastedSkillRequest'

import { installableNames, MAX_INSTALL_NAMES, previewSourceLabel } from './githubSkillInstall'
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
export function GithubSkillInstallDialog(props: DialogProps) {
  return <InstallDialog key={`${props.teamId}:${props.scope}`} {...props} />
}

type SourcePreview = GithubSkillPreview & { source: string; requested: string | null }

function InstallDialog({ teamId, scope, disabled, onInstalled }: DialogProps) {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState('')
  // Kept with the source text it was fetched for, so install never pairs it with later edits.
  const [preview, setPreview] = useState<SourcePreview | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  // The install succeeded: what it installed, from where.
  const [installed, setInstalled] = useState<{ results: SkillImportResult[]; from: string } | null>(
    null,
  )

  const reset = () => {
    setPreview(null)
    setSelected([])
    setInstalled(null)
  }

  // In the preview's order and never past the per-install limit, so Select all stops there too.
  const choose = (from: SourcePreview, next: ReadonlySet<string>) =>
    setSelected(
      from.skills
        .filter(
          (skill) =>
            !skill.problem &&
            (from.requested === null ||
              (skill.name === from.requested && requestedSkill(from, from.requested) === 'ready')),
        )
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

  const find = () => {
    const request = parsePastedSkillRequest(source)

    if (!request) {
      toast.error(t('Paste one skill command with a GitHub source.'))

      return
    }

    void run(t('Failed to load skill'), async () => {
      const result = await api.teamSkillsGithubPreview(teamId, request.source, scope)

      setPreview({ ...result, source: request.source, requested: request.name })
      setSelected(
        request.name
          ? requestedSkill(result, request.name) === 'ready'
            ? [request.name]
            : []
          : installableNames(result),
      )
    })
  }

  const install = (from: SourcePreview) =>
    run(t('Could not install the skills'), async () => {
      const { installed: skills } = await api.teamSkillsGithubInstall(
        teamId,
        { source: from.source, commitSha: from.commitSha, names: selected },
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
        description={t('Paste a GitHub repository, folder or a command for one skill.')}
        width={520}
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
                  onClick={close}
                >
                  {t('Cancel')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={pending || !preview || selected.length === 0}
                  onClick={() => preview && void install(preview)}
                >
                  {t('Install')}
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
          ) : (
            <GithubSkillSourceStep
              source={source}
              pending={pending}
              preview={preview}
              selected={selected}
              requested={preview?.requested ?? null}
              onSource={(value) => {
                setSource(value)
                reset()
              }}
              onFind={() => find()}
              onChoose={(next) => preview && choose(preview, next)}
            />
          )}
        </div>
      </Modal>
    </>
  )
}
