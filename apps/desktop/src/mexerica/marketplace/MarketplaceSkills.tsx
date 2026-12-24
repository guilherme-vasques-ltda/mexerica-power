import { useQuery } from '@tanstack/react-query'
import { Compass, Package } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { teamMembersQuery } from '../../lib/query/team'
import { canEditSkills } from '../../views/skills/skillsShared'
import { PluginTile } from '../plugins/PluginTile'
import { packsCapabilityQuery } from '../skill-packs/capability'
import { SkillPacks } from '../skill-packs/SkillPacks'
import { discoverCapabilityQuery } from '../skills-discover/capability'
import { askSkillList } from '../skill-scope'
import { SkillsDiscover } from '../skills-discover/SkillsDiscover'

import type { SkillScope } from '../../api'

/** The skill catalogs the server offers, opened in the same dialogs the Skills page uses. */
export function MarketplaceSkills({
  teamId,
  userId,
  onManage,
}: {
  teamId: string
  userId: string
  onManage: () => void
}) {
  const [scope, setScope] = useState<SkillScope>('personal')
  const discover = useQuery(discoverCapabilityQuery(teamId))
  const packs = useQuery(packsCapabilityQuery(teamId))
  const failed = discover.isError || packs.isError
  const role = useQuery(teamMembersQuery(teamId)).data?.find((member) => member.id === userId)?.role
  const disabled = scope === 'team' && !canEditSkills(role)
  const offered = Boolean(discover.data) || packs.data === true
  const scopes: { scope: SkillScope; label: string; about: string }[] = [
    { scope: 'team', label: t('Team'), about: t('Skills shared with everyone in this team') },
    {
      scope: 'personal',
      label: t('Personal'),
      about: t('Only you use them, in your Bots and jobs with Claude Code.'),
    },
  ]
  const shown = scopes.find((option) => option.scope === scope)
  // The dialogs refresh their own lists; the Skills page reads its list again when it opens.
  const changed = () => {}

  return (
    <section className="space-y-4" aria-labelledby="marketplace-skills">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="marketplace-skills" className="text-lg font-semibold">
          {t('Skills')}
        </h2>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            askSkillList(scope)
            onManage()
          }}
        >
          {t('Manage skills')}
        </Button>
      </div>
      {discover.isPending || packs.isPending ? (
        <p role="status" className="text-secondary">
          {t('Loading…')}
        </p>
      ) : failed && !offered ? (
        <div className="space-y-3">
          <p role="alert">{t('Could not load skills.')}</p>
          <Button
            variant="secondary"
            onClick={() => {
              void discover.refetch()
              void packs.refetch()
            }}
          >
            {t('Retry')}
          </Button>
        </div>
      ) : offered ? (
        <>
          <div className="space-y-2">
            <div className="flex gap-1">
              {scopes.map((option) => (
                <button
                  key={option.scope}
                  type="button"
                  aria-pressed={scope === option.scope}
                  onClick={() => setScope(option.scope)}
                  className="h-7 rounded-full px-2.5 text-[12px] text-tertiary hover:text-secondary aria-pressed:bg-surface-sunken aria-pressed:text-main"
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="text-[13px] text-secondary">{shown?.about}</p>
            {disabled && (
              <p className="text-[13px] text-secondary">
                {t('Only administrators and editors can add skills to the team.')}
              </p>
            )}
          </div>
          <div className="plugin-grid">
            <SkillsDiscover
              teamId={teamId}
              scope={scope}
              disabled={disabled}
              onInstalled={changed}
              trigger={(open) => (
                <PluginTile
                  logo={
                    <span
                      className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-line-control text-secondary"
                      aria-hidden
                    >
                      <Compass size={20} />
                    </span>
                  }
                  name={t('Discover skills')}
                  description={t('Find skills shared on skills.sh')}
                  meta="skills.sh"
                  action={
                    <Button variant="secondary" size="sm" disabled={disabled} onClick={open}>
                      {t('Open')}
                    </Button>
                  }
                />
              )}
            />
            <SkillPacks
              teamId={teamId}
              scope={scope}
              disabled={disabled}
              onChanged={changed}
              trigger={(open) => (
                <PluginTile
                  logo={
                    <span
                      className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-line-control text-secondary"
                      aria-hidden
                    >
                      <Package size={20} />
                    </span>
                  }
                  name={t('Skill packs')}
                  description={t('Install skill packs from official sources')}
                  meta=""
                  action={
                    <Button variant="secondary" size="sm" onClick={open}>
                      {t('Open')}
                    </Button>
                  }
                />
              )}
            />
          </div>
        </>
      ) : (
        <p role="status" className="plugin-empty">
          {t('This server does not offer skills to discover yet.')}
        </p>
      )}
    </section>
  )
}
