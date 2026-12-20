// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ArrowDown } from 'lucide-react'
import { Suspense, lazy, useState } from 'react'

import { t } from '../../i18n'
import { ABOUT_UPDATES_SECTION } from '../../mexerica/about/about'
import { AboutDialog } from '../../mexerica/about/AboutDialog'
import { requestSettingsSection } from '../../mexerica/settings-link/openSettings'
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
  const [aboutOpen, setAboutOpen] = useState(false)
  const askToUpdate = () => setAsking(true)
  const closeAbout = () => setAboutOpen(false)
  const openAboutUpdates = () => {
    setAboutOpen(false)
    requestSettingsSection(ABOUT_UPDATES_SECTION)
  }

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
      <AboutDialog open={aboutOpen} onClose={closeAbout} onOpenUpdates={openAboutUpdates} />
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
    aboutOpen,
    openAbout: () => setAboutOpen(true),
    closeAbout,
    openAboutUpdates,
    askToUpdate,
    togglePalette: () => setPaletteOpen((open) => !open),
    dialogs,
  }
}
