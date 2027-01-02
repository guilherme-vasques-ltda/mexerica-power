import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { openDriveDocument } from '../../drive/open'
import { memoryTabTarget } from '../../memory-center/settings-route'
import { PERSONAL_NOTES_PAGE } from '../../personal-notes/contract'
import { askNote } from '../../personal-notes/openNote'
import { request } from '../../projects/client'
import { requestSettingsSection } from '../../settings-link/openSettings'
import { askSkillScope } from '../../skill-scope'

import type { SourceTarget } from './types'

/** Opens what a source found on its own page; a file is only shown in its folder. */
export function openSource(
  teamId: string,
  target: SourceTarget,
  openPage: (id: string) => void,
): void {
  switch (target.kind) {
    case 'documents':
    case 'wiki':
      return openDriveDocument(teamId, target.id, target.kind === 'wiki')
    case 'notes':
      askNote(teamId, target.id)

      return openPage(PERSONAL_NOTES_PAGE)
    case 'skills':
      askSkillScope(target.name, target.scope)

      return requestSettingsSection('workspace.skills', target.name)
    case 'memories':
      return requestSettingsSection(memoryTabTarget(target.scope), target.word)
    case 'files':
      request(teamId, {
        kind: 'revealFile',
        projectId: target.projectId,
        path: target.path,
      }).catch((error: unknown) => toast.apiError(t('Could not show the file'), error))
  }
}
