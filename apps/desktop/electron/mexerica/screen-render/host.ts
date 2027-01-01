// This computer's wiring of the screen drawing, kept out of the tunnel's index.ts.
import { existsSync } from 'node:fs'
import path from 'node:path'

import { app } from 'electron'

import { embeddedFonts } from './fonts.ts'
import { ScreenRenderStream } from './stream.ts'

import type { Draw } from './stream.ts'

let fonts: Promise<string> | undefined

/** The built app keeps `public/` in `dist/`; a development run reads it where it is. */
function folders() {
  const root = app.getAppPath()
  const built = path.join(root, 'dist', 'motion')

  return {
    nunito: path.join(root, 'node_modules', '@fontsource-variable', 'nunito'),
    motion: existsSync(built) ? built : path.join(root, 'public', 'motion'),
  }
}

const draw: Draw = async (screen) => {
  fonts ??= embeddedFonts(folders()).catch((error: unknown) => {
    fonts = undefined
    throw error
  })

  // Loaded on the first screen: the tunnel is wired up where Electron's windows are not there.
  const { renderScreen } = await import('./render.ts')

  return renderScreen(screen, await fonts)
}

/** The tunnel's render stream, for tunnel-streams.ts. */
export const screenRenderStreams = () => ({
  connectRender: () => new ScreenRenderStream(draw),
})
