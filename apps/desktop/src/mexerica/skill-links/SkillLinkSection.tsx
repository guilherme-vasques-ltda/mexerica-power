import { useState } from 'react'

import { Age } from '../../components/Age'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { originUrl } from '../../views/skills/githubSkillUpdates'
import { skillProblemText } from '../skill-problem'

import { LinkSkillDialog } from './LinkSkillDialog'
import { ChangedFiles, Review } from './SkillLinkReview'
import { useSkillLinks } from './useSkillLinks'

import type { LinkMode } from './contract'
import type { SkillScope } from '../../api'

const MODE_LABELS: Record<LinkMode, () => string> = {
  notify: () => t('Tell me and wait for my review'),
  auto: () => t('Update on its own when nothing in it can run'),
  off: () => t('Do not check'),
}

/** The skill's link to GitHub in its pane: where it comes from, new versions, and how they arrive. */
export function SkillLinkSection({
  teamId,
  scope,
  name,
  canEdit,
  canUnlink,
  onChanged,
}: {
  teamId: string
  scope: SkillScope
  name: string
  canEdit: boolean
  canUnlink: boolean
  /** Reloads the list and this skill's pane after an update. */
  onChanged: () => void
}) {
  const { offered, byName, refresh } = useSkillLinks(teamId, scope)
  const [linking, setLinking] = useState(false)
  const link = byName.get(name)

  if (!offered) return null
  const act = async (title: string, action: () => Promise<unknown>) => {
    try {
      await action()
      await refresh()
    } catch (err) {
      toast.apiError(title, err, { safeDescription: (code) => skillProblemText(code) })
    }
  }
  const done = () => {
    void refresh()
    onChanged()
  }

  return (
    <section className="space-y-2">
      <div className="text-[11px] uppercase tracking-wide text-tertiary">{t('GitHub link')}</div>
      {!link ? (
        <>
          <p className="text-[12px] text-tertiary">
            {t('Added here. Link it to a GitHub folder to get its new versions.')}
          </p>
          {canEdit && (
            <Button type="button" size="sm" variant="secondary" onClick={() => setLinking(true)}>
              {t('Link to GitHub')}
            </Button>
          )}
          <LinkSkillDialog
            teamId={teamId}
            scope={scope}
            name={name}
            open={linking}
            onClose={() => setLinking(false)}
            onLinked={done}
          />
        </>
      ) : (
        <>
          <div className="grid grid-cols-[92px_1fr] gap-x-3 gap-y-1 text-[12px]">
            <span className="text-tertiary">{t('Repository')}</span>
            <a
              className="truncate text-secondary hover:underline"
              href={originUrl(link)}
              target="_blank"
              rel="noreferrer"
            >
              {link.repo}
            </a>
            <span className="text-tertiary">{t('Branch')}</span>
            <span className="text-secondary">{link.ref ?? t('default')}</span>
            <span className="text-tertiary">{t('Folder')}</span>
            <span className="truncate font-mono text-secondary">{link.path || '/'}</span>
            <span className="text-tertiary">{t('Version')}</span>
            <span className="font-mono text-secondary">{link.commitSha.slice(0, 7)}</span>
            {link.checkedAt && (
              <>
                <span className="text-tertiary">{t('Checked')}</span>
                <span className="text-secondary">
                  <Age value={link.checkedAt} />
                </span>
              </>
            )}
          </div>
          {link.fromPack ? (
            <p className="text-[12px] text-tertiary">
              {t('Its new versions come through its skill pack.')}
            </p>
          ) : (
            <>
              <label className="flex flex-col gap-1 text-[12px]">
                <span className="text-tertiary">{t('When GitHub has a new version')}</span>
                <AppSelect
                  size="sm"
                  value={link.mode}
                  disabled={!canEdit}
                  ariaLabel={t('When GitHub has a new version')}
                  options={(['notify', 'auto', 'off'] as const).map((mode) => ({
                    value: mode,
                    label: MODE_LABELS[mode](),
                  }))}
                  onValueChange={(mode) =>
                    void act(t('Could not save'), () =>
                      window.api.mexericaSkillLinkMode(teamId, name, mode as LinkMode, scope),
                    )
                  }
                />
              </label>
              {link.missing && (
                <p className="text-[12px] text-status-warning">
                  {t('Source folder no longer exists')}
                </p>
              )}
              {link.update && (
                <div className="flex flex-col gap-2 rounded-md bg-status-warning/10 px-2.5 py-2 text-[12px]">
                  <span className="text-status-warning">
                    {t('New version {commit} on GitHub', {
                      commit: link.update.latestCommit.slice(0, 7),
                    })}
                  </span>
                  <ChangedFiles
                    changes={link.update.changes}
                    executables={link.update.executables}
                  />
                  {canEdit && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void act(t('Could not save'), () =>
                          window.api.mexericaSkillLinkSkip(
                            teamId,
                            name,
                            link.update?.latestCommit ?? '',
                            scope,
                          ),
                        )
                      }
                    >
                      {t('Skip this version')}
                    </Button>
                  )}
                </div>
              )}
              {canEdit && (
                <Review
                  key={link.update?.latestCommit ?? link.commitSha}
                  teamId={teamId}
                  scope={scope}
                  link={link}
                  onDone={done}
                />
              )}
              {canUnlink && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void act(t('Could not unlink'), () =>
                      window.api.mexericaSkillLinkUnlink(teamId, name, scope),
                    )
                  }
                >
                  {t('Unlink')}
                </Button>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
