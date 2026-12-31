import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'

/** What a Viewer reads on an empty list of maps or designs, where the others get the start screen. */
export function ViewerEmptyNote({ teamId, map }: { teamId: string; map?: boolean }) {
  if (useTeamRole(teamId) !== 'VIEWER') return null

  return (
    <p className="p-4 text-sm text-tertiary">
      {map
        ? t('Architecture diagrams map how your systems connect.')
        : t(
            "Lay out a product's screens on one canvas: live HTML frames, sections, notes and the flow between them.",
          )}
    </p>
  )
}
