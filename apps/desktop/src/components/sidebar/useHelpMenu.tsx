// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy, useState } from 'react'

import { AboutDialog } from '../../mexerica/about/AboutDialog'
import { openUpdates } from '../../mexerica/desktop-updates/open'
import { useReadyUpdate } from '../useReadyUpdate'

const DevPalette = import.meta.env.DEV
  ? lazy(() => import('../../devtools/palette').then((m) => ({ default: m.DevPalette })))
  : null

/** The help menu's state and the dialogs its items open; they outlive the menu. */
export type HelpMenuState = ReturnType<typeof useHelpMenu>

/**
 * What the help items need: a ready update and the About and dev palette dialogs. Render
 * `dialogs` beside the menu, never inside it, so they stay open once it closes.
 */
export function useHelpMenu(onOpenShortcutsHelp?: () => void) {
  const update = useReadyUpdate()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const closeAbout = () => setAboutOpen(false)

  const dialogs = (
    <>
      <AboutDialog open={aboutOpen} onClose={closeAbout} onOpenUpdates={openUpdates} />
      {DevPalette && paletteOpen && (
        <Suspense fallback={null}>
          <DevPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        </Suspense>
      )}
    </>
  )

  return {
    update,
    onOpenShortcutsHelp,
    openAbout: () => setAboutOpen(true),
    togglePalette: () => setPaletteOpen((open) => !open),
    dialogs,
  }
}
