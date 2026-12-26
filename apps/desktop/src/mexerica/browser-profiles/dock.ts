import { browserDock } from '../../app/workspace/store/dockBrowserTabs.ts'
import { createWorkspaceTabFromNavigation } from '../../app/workspaceTabFactory.ts'
import { emptyNavigation } from '../../lib/app-routes/parseShared.ts'
import { getBrowserAudio, restoreBrowserAudio } from '../browser-audio/store.ts'
import { cleanUrl } from './library.ts'
import type { Link } from './library.ts'
import type { ProfileKey } from '../../../shared/mexerica/browser-profiles.ts'

export function sameProfile(tabId: string, profile: ProfileKey) {
  const dock = browserDock(tabId)

  if (!dock) return []
  const team = dock.bucket.tabs.find((t) => t.id === tabId)?.scope.teamId

  return dock.bucket.tabs.filter(
    (t) =>
      t.active === 'team.browser' &&
      t.scope.teamId === team &&
      (t.browserProfile ? t.browserProfile.id === profile.id : profile.kind === 'personal'),
  )
}

export function savePages(tabId: string, profile: ProfileKey): Link[] {
  return sameProfile(tabId, profile).flatMap((tab) => {
    const url = cleanUrl(tab.browserUrl)

    if (!url) return []

    return [
      {
        url,
        label: (tab.pageMeta?.title || tab.restoredTitle || new URL(url).host).slice(0, 100),
        muted: getBrowserAudio(tab.id).muted,
        active: tab.id === tabId,
        zoom: tab.browserZoom,
      },
    ]
  })
}

export function openPages(tabId: string, profile: ProfileKey, links: Link[]) {
  const dock = browserDock(tabId)
  const teamId = dock?.bucket.tabs.find((t) => t.id === tabId)?.scope.teamId

  if (!dock || !teamId || profile.kind === 'bot') return
  const { store, sessionKey } = dock
  const added = links.slice(0, 50).flatMap((link) => {
    const url = cleanUrl(link.url)

    if (!url) return []
    const tab = createWorkspaceTabFromNavigation(
      emptyNavigation({ kind: 'team', teamId }, 'team.browser', { browserUrl: url }),
    )

    tab.browserProfile = { id: profile.id, kind: profile.kind }
    tab.browserZoom = link.zoom
    tab.restoredTitle = link.label
    if (link.muted !== undefined) restoreBrowserAudio(tab.id, { muted: link.muted })
    store.dispatch({ type: 'openTab', sessionKey, tab, options: { background: true } })

    return [{ id: tab.id, active: link.active }]
  })
  const target = added.find((t) => t.active) ?? added[0]

  if (target) store.dispatch({ type: 'activateTab', sessionKey, tabId: target.id })
}
export function focusPage(tabId: string) {
  const dock = browserDock(tabId)

  dock?.store.dispatch({ type: 'activateTab', sessionKey: dock.sessionKey, tabId })
}
export function zoomPage(tabId: string, zoom: number) {
  browserDock(tabId)?.store.dispatch({
    type: 'updateTab',
    tabId,
    updater: (tab) => ({ ...tab, browserZoom: zoom }),
    history: 'replace',
  })
}
