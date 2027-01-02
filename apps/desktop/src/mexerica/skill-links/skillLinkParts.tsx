import { buildSkillColumns } from '../../views/skills/skillColumns'

import { skillOriginColumn } from './originColumn'
import { SkillLinkSection } from './SkillLinkSection'
import { useSkillLinks } from './useSkillLinks'

import type { SkillScope } from '../../api'

/** What skill links add to the Skills page: a source column and a section in the skill's pane. */
export function useSkillLinkParts(
  teamId: string,
  scope: SkillScope,
  can: { canEdit: boolean; canDelete: boolean },
  /** Reloads the list and the named skill's pane. */
  onChanged: (name: string | null) => void,
) {
  const links = useSkillLinks(teamId, scope)

  return {
    /** Shows a skill that changed. An install or an update changes the links on the server too. */
    show: (name: string | null) => {
      void links.refresh()
      onChanged(name)
    },
    /** The page's columns, with the source after the description when the server offers links. */
    columns: (shadowed?: ReadonlySet<string>) => {
      const columns = buildSkillColumns(shadowed)

      if (!links.offered) return columns
      const at = columns.findIndex((column) => column.key === 'description') + 1

      return [...columns.slice(0, at), skillOriginColumn(links.byName), ...columns.slice(at)]
    },
    /** Where one skill comes from, for other lists of the page. */
    origin: links.offered ? skillOriginColumn(links.byName).render : undefined,
    pane: (name: string) => (
      <SkillLinkSection
        teamId={teamId}
        scope={scope}
        name={name}
        canEdit={can.canEdit}
        canUnlink={can.canDelete}
        onChanged={() => onChanged(name)}
      />
    ),
  }
}
