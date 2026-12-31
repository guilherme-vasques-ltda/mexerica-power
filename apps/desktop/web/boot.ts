import './main.ts'
import '../electron/preload.ts'
import './web.css'

// The app reads `window.api` as its modules run.
void import('../src/main.tsx').then(async () => {
  const { followNarrowView } = await import('./narrow.ts')

  followNarrowView()
})
