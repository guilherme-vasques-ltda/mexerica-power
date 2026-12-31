import './main.ts'
import '../electron/preload.ts'
import './web.css'

// The app reads `window.api` as its modules run. It loads on its own so the page can check itself
// without the DOM typings the whole app and the main process would disagree about.
const [app] = Object.values(import.meta.glob('../src/main.tsx'))

void app?.().then(async () => {
  const { followNarrowView } = await import('./narrow.ts')

  followNarrowView()
})
