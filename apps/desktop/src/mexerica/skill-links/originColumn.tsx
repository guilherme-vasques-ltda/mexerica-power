import { t } from '../../i18n'

import type { TeamSkillSummary } from '../../api'
import type { Column } from '../../components/Table'
import type { SkillLink } from './contract'

/** Where each skill comes from, with a mark when GitHub has a newer version. */
export function skillOriginColumn(links: ReadonlyMap<string, SkillLink>): Column<TeamSkillSummary> {
  return {
    key: 'mexerica-origin',
    header: t('Source'),
    width: 200,
    sortAccessor: (row) => links.get(row.name)?.repo ?? '',
    render: (row) => {
      const link = links.get(row.name)

      if (!link) return <span className="text-tertiary text-[12px]">{t('Added here')}</span>

      return (
        <span className="flex min-w-0 items-center gap-1.5 text-[12px]">
          <span className="truncate text-secondary" title={link.repo}>
            {link.repo}
          </span>
          {link.update && (
            <span className="shrink-0 rounded-full bg-status-warning/10 px-1.5 py-0.5 text-[11px] text-status-warning">
              {t('New version')}
            </span>
          )}
        </span>
      )
    },
  }
}
