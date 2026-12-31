import './main.ts'
import '../electron/preload.ts'
import './web.css'
import { missing } from './electron.ts'

// The app reads `window.api` as its modules run.
void import('../src/main.tsx').then(async () => {
  const { followNarrowView } = await import('./narrow.ts')

  followNarrowView()
})

/** For the proof: what the screens asked for and the browser does not have. */
Object.assign(window, { webMissing: () => Object.fromEntries(missing) })
