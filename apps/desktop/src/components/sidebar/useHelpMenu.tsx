// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ArrowDown } from 'lucide-react'
import { Suspense, lazy, useState } from 'react'

import { t } from '../../i18n'
import { ConfirmDialog } from '../ConfirmDialog'
import { useChangelog } from '../useChangelog'
import { useReadyUpdate } from '../useReadyUpdate'
import { WhatsNewReader } from '../WhatsNewReader'

const DevPalette = import.meta.env.DEV
  ? lazy(() => import('../../devtools/palette').then((m) => ({ default: m.DevPalette })))
  : null

/** The help menu's state and the dialogs its items open; they outlive the menu. */
export type HelpMenuState = ReturnType<typeof useHelpMenu>

/**
 * What the help items need: the changelog, a ready update, and the dialogs
 * (the What's new reader, the update confirmation, the dev palette). Render
 * `dialogs` beside the menu, never inside it, so they stay open once it closes.
 */
export function useHelpMenu(onOpenShortcutsHelp?: () => void) {
  const changelog = useChangelog()
  const update = useReadyUpdate()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  const askToUpdate = () => setAsking(true)

  // A newer release that starts downloading takes the offer back until it is ready.
  if (asking && update?.percent !== null) setAsking(false)
  const dialogs = (
    <>
      {update && (
        <ConfirmDialog
          open={asking}
          title={t('Update ready')}
          description={t(
            'Restart to finish installing Nuphos {version}. Bots and tasks on this computer stop, so replies still running there are cut off.',
            { version: update.version },
          )}
          confirmLabel={t('Update')}
          cancelLabel={t('Not now')}
          icon={<ArrowDown className="h-4 w-4" strokeWidth={2} />}
          onConfirm={update.install}
          onClose={() => setAsking(false)}
        />
      )}
      {changelog.readerEntry && (
        <WhatsNewReader entry={changelog.readerEntry} onClose={changelog.closeReader} />
      )}
      {DevPalette && paletteOpen && (
        <Suspense fallback={null}>
          <DevPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        </Suspense>
      )}
    </>
  )

  return {
    changelog,
    update,
    onOpenShortcutsHelp,
    askToUpdate,
    togglePalette: () => setPaletteOpen((open) => !open),
    dialogs,
  }
}
