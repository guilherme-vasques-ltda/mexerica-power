// The Skyberga bar with a live request, or paused, for card.e2e.mjs: /card.html?lang=en&state=paused.
// What the page asks of main goes to `window.asked`.
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)
await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/skyberga/hud-window.css')
const { SkybergaHudApp } = await import('../../src/mexerica/skyberga/SkybergaHudApp')
const { NO_ACTIVITY } = await import('../../src/mexerica/skyberga/bar-view')
const { createMemoryBridge } = await import('../../src/mexerica/skyberga/memory-bridge')
const { createMemorySettingsBridge } = await import('../../src/mexerica/skyberga/memory-settings')
const { createSkybergaFixtures } = await import('../../../../packages/skyberga/src/fixtures')

const none = () => {}
const asked: string[] = []
const f = createSkybergaFixtures(Date.now())
const snapshot =
  params.get('state') === 'paused'
    ? { ...f.paused_human, pauseReason: 'manual', canResume: true }
    : f.awaiting_approval
const session = createMemoryBridge(snapshot as never)

Object.assign(window, { asked })
createRoot(document.getElementById('root')!).render(
  <SkybergaHudApp
    api={
      {
        session: {
          ...session,
          command: (command: Parameters<typeof session.command>[0]) => {
            asked.push('decision' in command ? command.decision : command.type)

            return session.command(command)
          },
        },
        settings: createMemorySettingsBridge({ enabled: true }),
        getCropPreviewSrc: async () => null,
        onFocusRequest: () => none,
      } as never
    }
    conversationId="demo"
    onSend={none}
    onClose={none}
    onOpenSettings={none}
    theme="inherit"
    bar={{ update: NO_ACTIVITY, onMove: none }}
  />,
)
