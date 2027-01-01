import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { useProjectCloneEnabled } from '../clone/projectClonePref'
import { PROJECT_LIMITS } from '../contract'
import { RepoList } from '../RepoList'
import { StartFromScratch } from '../start/StartFromScratch'

import { KindCards } from './KindCards'
import { MoreOptions } from './MoreOptions'
import { VisibilityRadios } from './VisibilityRadios'

import type { ProjectDraft } from '../contract'
import type { StartChoice } from '../start/StartFromScratch'
import type { ProjectKind } from './KindCards'

/** The fields of a project being created; only one with code asks about repositories. */
export function NewProjectFields({
  teamId,
  userId,
  kind,
  onKind,
  draft,
  onChange,
  start,
  onStart,
  makesFolders,
  busy,
}: {
  teamId: string
  userId: string
  kind: ProjectKind
  onKind: (kind: ProjectKind) => void
  draft: ProjectDraft
  onChange: (patch: Partial<ProjectDraft>) => void
  start: StartChoice
  onStart: (patch: Partial<StartChoice>) => void
  makesFolders: boolean
  busy: boolean
}) {
  const cloneEnabled = useProjectCloneEnabled()

  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4 text-[13px] text-main">
      <KindCards kind={kind} disabled={busy} onChange={onKind} />
      <label className="block space-y-1">
        {t('Name')}
        <input
          autoFocus
          className={`${fieldClass} h-9 w-full px-3`}
          maxLength={PROJECT_LIMITS.name}
          value={draft.name}
          placeholder={kind === 'code' ? t('E.g.: New shop') : t('E.g.: Anniversary campaign')}
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </label>
      {kind === 'code' && (
        <>
          <RepoList
            teamId={teamId}
            editable
            repos={draft.repos}
            onChange={(repos) => onChange({ repos })}
          />
          {cloneEnabled && <StartFromScratch teamId={teamId} value={start} onChange={onStart} />}
        </>
      )}
      <label className="block">
        {t('What do Agents need to know?')}{' '}
        <span className="text-secondary">({t('optional')})</span>
        <textarea
          rows={3}
          maxLength={PROJECT_LIMITS.instructions}
          className={`${fieldClass} mt-1 w-full resize-y p-2.5`}
          value={draft.instructions}
          onChange={(event) => onChange({ instructions: event.target.value })}
          placeholder={t('Goal, deadline, what to avoid')}
        />
      </label>
      <VisibilityRadios
        teamId={teamId}
        visibility={draft.visibility}
        memberIds={draft.memberIds}
        onChange={onChange}
      />
      <MoreOptions
        teamId={teamId}
        userId={userId}
        draft={draft}
        makesFolders={makesFolders}
        disabled={busy}
        onChange={onChange}
      />
    </fieldset>
  )
}
