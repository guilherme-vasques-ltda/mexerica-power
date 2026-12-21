import { BookOpen, FileSearch, Globe, ImagePlus, ScanEye } from 'lucide-react'
import { useCallback, useState } from 'react'

import { focusAtEndSoon } from '../../components/agent/panel/composerSerialize'
import { MenuItem } from '../../components/ui/menu'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { chatImageStudioAvailable } from '../chat-images/chatImageQuery'
import { ChatImageStudio } from '../chat-images/ChatImageStudio'
import { useDriveEnabled } from '../drive/useDriveEnabled'
import { useEngineEnabled } from '../engine/useEngineEnabled'
import { metaPdfApi } from '../meta-pdf/api'
import { MetaPdfDialog } from '../meta-pdf/MetaPdfDialog'
import { PublicSearchDialog } from '../public-search/PublicSearchDialog'
import { usePublicSearchAvailable } from '../public-search/publicSearchQuery'
import { VisionDialog } from '../vision/VisionDialog'

import { WikiExcerpt } from './WikiExcerpt'

import type { ChatImageScope } from '../../../shared/mexerica/chat-images'
import type { ComposerState } from '../../components/agent/panel/useComposerState'

export function useDraftSources(
  state: Pick<ComposerState, 'ref' | 'readText' | 'syncEmpty'>,
  readOnly: boolean,
  draftKey?: string,
  teamId?: string,
  /** The person's own saved conversation; the new-chat composer has none. */
  imageScope?: ChatImageScope,
) {
  const user = useCurrentUser()
  const enabled = useEngineEnabled()
  const wiki = useDriveEnabled(enabled) && Boolean(teamId)
  const [dialog, show] = useState<{
    kind: 'vision' | 'wiki' | 'images' | 'meta-pdf' | 'search'
    scope: string
  }>()
  const searchAvailable = usePublicSearchAvailable(enabled && !readOnly ? imageScope : undefined)
  const scope = JSON.stringify([
    user?.id,
    teamId,
    draftKey,
    imageScope?.teamId,
    imageScope?.sessionId,
  ])
  const close = useCallback(() => show(undefined), [])

  if (dialog && (dialog.scope !== scope || readOnly || !enabled)) close()
  if (!enabled || !user || readOnly || !draftKey) return { enabled: enabled && !readOnly }
  const vision = typeof window !== 'undefined' && typeof window.api?.visionProviders === 'function'
  const images = imageScope && chatImageStudioAvailable() ? imageScope : undefined
  const metaPdf = teamId ? metaPdfApi() : null
  const search = imageScope && searchAvailable ? imageScope : undefined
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
    enabled,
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
        {images && (
          <MenuItem
            icon={<ImagePlus className="size-3.5" />}
            onClick={() => show({ kind: 'images', scope })}
          >
            {t('Create or edit images')}
          </MenuItem>
        )}
        {metaPdf && (
          <MenuItem
            icon={<FileSearch className="size-3.5" />}
            onClick={() => show({ kind: 'meta-pdf', scope })}
          >
            {t('Ask Meta about a PDF')}
          </MenuItem>
        )}
        {search && (
          <MenuItem
            icon={<Globe className="size-3.5" />}
            onClick={() => show({ kind: 'search', scope })}
          >
            {t('Search the web')}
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
        {images && visible === 'images' && (
          <ChatImageStudio
            key={scope}
            scope={{ teamId: images.teamId, sessionId: images.sessionId }}
            onClose={close}
          />
        )}
        {metaPdf && teamId && visible === 'meta-pdf' && (
          <MetaPdfDialog key={scope} teamId={teamId} api={metaPdf} onClose={close} />
        )}
        {search && visible === 'search' && (
          <PublicSearchDialog
            key={scope}
            scope={{ teamId: search.teamId, sessionId: search.sessionId }}
            onClose={close}
          />
        )}
        {wiki && teamId && visible === 'wiki' && (
          <WikiExcerpt teamId={teamId} userId={user.id} onClose={close} onInsert={insert} />
        )}
      </>
    ),
  }
}
