import { t } from '../../i18n'

import { builtinGuideOf } from './builtin-guides'

/** What a connector's page says about Skills: the one that ships with Mexerica, or that none does. */
export function ConnectorSkills({ connector, name }: { connector?: string; name: string }) {
  const skill = builtinGuideOf(connector)

  return (
    <section className="space-y-0.5">
      <h3 className="text-[13px] font-medium text-main">{t('Skills')}</h3>
      <p className="text-[12.5px] text-secondary">
        {skill
          ? t(
              'Your Bots already have the “{skill}” Skill, which teaches them to use {name}. Opening or connecting installs nothing.',
              { skill, name },
            )
          : t('No Skill is linked to this connector. Opening or connecting installs none.')}
      </p>
    </section>
  )
}
