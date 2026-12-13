import { BookOpen, ScanEye } from 'lucide-react'
import { useCallback, useState } from 'react'

import { focusAtEndSoon } from '../../components/agent/panel/composerSerialize'
import { MenuItem } from '../../components/ui/menu'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { useDriveEnabled } from '../drive/useDriveEnabled'
import { VisionDialog } from '../vision/VisionDialog'

import { WikiExcerpt } from './WikiExcerpt'

import type { ComposerState } from '../../components/agent/panel/useComposerState'

export function useDraftSources(
  state: Pick<ComposerState, 'ref' | 'readText' | 'syncEmpty'>,
  readOnly: boolean,
  draftKey?: string,
  teamId?: string,
) {
  const user = useCurrentUser()
  const wiki = useDriveEnabled() && Boolean(teamId)
  const [dialog, show] = useState<{ kind: 'vision' | 'wiki'; scope: string }>()
  const scope = JSON.stringify([user?.id, teamId, draftKey])
  const close = useCallback(() => show(undefined), [])

  if (dialog && (dialog.scope !== scope || readOnly)) close()
  if (!user || readOnly || !draftKey) return {}
  const vision = typeof window !== 'undefined' && typeof window.api?.visionProviders === 'function'
  const insert = (text: string) => {
    const editor = state.ref.current

    if (!editor || !text.trim()) return
    // Keep existing mention and attachment chips. Provider output is plain text only.
    editor.append(document.createTextNode((state.readText() ? '\n\n' : '') + text.trim()))
    state.syncEmpty()
    close()
    focusAtEndSoon(state.ref)
  }
  const visible = dialog?.scope === scope ? dialog.kind : undefined

  return {
    items: (
      <>
        {vision && (
          <MenuItem
            icon={<ScanEye className="size-3.5" />}
            onClick={() => show({ kind: 'vision', scope })}
          >
            {t('Analyze an image')}
          </MenuItem>
        )}
        {wiki && (
          <MenuItem
            icon={<BookOpen className="size-3.5" />}
            onClick={() => show({ kind: 'wiki', scope })}
          >
            {t('Quote a Wiki page')}
          </MenuItem>
        )}
      </>
    ),
    dialog: (
      <>
        {vision && visible === 'vision' && <VisionDialog onClose={close} onInsert={insert} />}
        {wiki && teamId && visible === 'wiki' && (
          <WikiExcerpt teamId={teamId} userId={user.id} onClose={close} onInsert={insert} />
        )}
      </>
    ),
  }
}
