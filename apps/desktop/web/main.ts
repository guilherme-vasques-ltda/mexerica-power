// The channel tables of the main process, registered in the page. Those that need the computer
// load too and refuse when called; the ones left out have nothing a browser could do.
import { ipcMain } from 'electron'

import { downloadChannels } from './downloads.ts'
import { loadChannelsWhenNeeded, NotInBrowser } from './electron.ts'
import { endLeftSession } from './left-session.ts'
import './opened-link.ts'

import { accountsChannels } from '../electron/main/channels-accounts'
import { agentChannels } from '../electron/main/channels-agent'
import { agentReadChannels } from '../electron/main/channels-agent-read'
import { agentChannelChannels } from '../electron/main/channels-agent-channels'
import { appChannels } from '../electron/main/channels-app'
import { boxChannels } from '../electron/main/channels-box'
import { gitChannels } from '../electron/main/channels-git'
import { monitoringChannels } from '../electron/main/channels-monitoring'
import { teamChannels } from '../electron/main/channels-team'
import { mexericaAgentChannels } from '../electron/mexerica/agent-channels'
import { mexericaChannels } from '../electron/mexerica/main-channels'
import { reportWindowSurface, windowSurfaceChannels } from './window-surface.ts'

/** What the computer answers in the Desktop, answered by the page. */
const webChannels = {
  'app:getVersion': () => 'web',
  'app:getPlatform': () => 'linux',
  'app:setNativeTheme': () => undefined,
  'app:setLocale': () => undefined,
  'app:setDockBadge': (_e: unknown, count: number) => {
    document.title = count > 0 ? `(${String(count)}) Mexerica` : 'Mexerica'
  },
  'app:openExternal': (_e: unknown, url: string) => {
    if (/^https?:/u.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
  },
  // A provider signs in through the page's own server, which brings the browser back here.
  'auth:login': async (_e: unknown, provider: string) => {
    const answer = await endLeftSession()
      .then(() =>
        fetch(`/api/web-auth/start?provider=${encodeURIComponent(provider)}`, {
          method: 'POST',
          headers: { 'x-mexerica-web': '1' },
        }),
      )
      .catch(() => null)
    const body = answer?.ok ? ((await answer.json()) as { location: string }) : null

    location.assign(body?.location ?? '/?web-signin=unavailable')

    return new Promise(() => {})
  },
  'auth:cancelLogin': () => undefined,
  ...downloadChannels,
  ...windowSurfaceChannels,
  'window:take-page': () => null,
  // No changes of this computer to undo.
  'mexerica:checkpoints': () => null,
  // No videos kept on this computer.
  'mexerica:listLocalVideos': () => [],
  // No page of the computer's own browser to show.
  'browser:live': () => ({ tabs: [] }),
  ...Object.fromEntries(
    [
      'k8s:listPortForwards',
      'local-diagnostics:get-state',
      'local-diagnostics:subscribe',
      'localRuntime:getState',
      'localRuntime:latestAgentVersions',
      'project-workspaces:list',
      'resource-monitor:available',
    ].map((name) => [
      name,
      () => {
        throw new NotInBrowser(name)
      },
    ]),
  ),
}

const channels = {
  ...appChannels,
  ...mexericaChannels,
  ...mexericaAgentChannels,
  ...teamChannels,
  ...accountsChannels,
  ...monitoringChannels,
  ...gitChannels,
  ...agentChannels,
  ...agentReadChannels,
  ...agentChannelChannels,
  ...boxChannels,
  ...webChannels,
}

for (const [name, handler] of Object.entries(channels)) ipcMain.handle(name, handler as never)
ipcMain.on('window-session:report-surface', reportWindowSurface)

let channelsMoreAttempts = 0

loadChannelsWhenNeeded(async () => {
  const attempt = channelsMoreAttempts

  channelsMoreAttempts += 1
  const base = import.meta.env.DEV ? '/web/channels-more.ts' : __WEB_CHANNELS_MORE_URL__
  const { registerMoreChannels } =
    attempt === 0
      ? await import('./channels-more.ts')
      : await import(/* @vite-ignore */ `${base}?retry=${String(attempt)}`)

  registerMoreChannels()
})
