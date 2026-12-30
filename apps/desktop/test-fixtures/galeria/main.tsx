// Copyright Guilherme Vasques Ltda. See NOTICE.
import '@fontsource-variable/nunito'

import { receiveAgentAvatars } from '../../src/lib/agentAvatarChoices'

import { parseAddress } from './address'
import { FIXTURE_SESSION, installFixtureApi, openedAt } from './mock-api'

const address = parseAddress(location.search)

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('atlas.theme', address.theme)
document.documentElement.classList.toggle('light', address.theme === 'light')
installFixtureApi()
receiveAgentAvatars([{ sessionId: FIXTURE_SESSION, avatar: 'base' }], openedAt)

await import('../../src/index.css')
const { Gallery } = await import('./Gallery')

const { createRoot } = await import('react-dom/client')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')

createRoot(document.getElementById('root')!).render(
  <ThemeProvider isolated>
    <ToastProvider>
      <Gallery address={address} />
    </ToastProvider>
  </ThemeProvider>,
)
