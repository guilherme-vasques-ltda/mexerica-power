// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { SkillPacks } from '../../mexerica/skill-packs/SkillPacks'
import { SkillsDiscover } from '../../mexerica/skills-discover/SkillsDiscover'

import { GithubSkillInstallDialog } from './GithubSkillInstallDialog'
import { GithubSkillUpdatesDialog } from './GithubSkillUpdatesDialog'

import type { SkillScope } from '../../api'

/** The Skills toolbar's GitHub actions: check installed skills for updates, and install new ones. */
export function GithubSkillActions({
  teamId,
  scope,
  disabled,
  openSkill,
  onChanged,
}: {
  teamId: string
  scope: SkillScope
  disabled: boolean
  openSkill: string | null
  /** Reloads the list and the named skill's pane. */
  onChanged: (name: string | null) => void
}) {
  return (
    <>
      <GithubSkillUpdatesDialog
        teamId={teamId}
        scope={scope}
        disabled={disabled}
        onUpdated={() => onChanged(openSkill)}
        onReview={onChanged}
      />
      <GithubSkillInstallDialog
        teamId={teamId}
        scope={scope}
        disabled={disabled}
        onInstalled={onChanged}
      />
      <SkillPacks teamId={teamId} scope={scope} disabled={disabled} onChanged={onChanged} />
      <SkillsDiscover teamId={teamId} scope={scope} disabled={disabled} onInstalled={onChanged} />
    </>
  )
}
