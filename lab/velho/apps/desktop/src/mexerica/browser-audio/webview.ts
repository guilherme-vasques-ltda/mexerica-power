import { agentWebviewPreferences } from '../../app/workspace/watchedDockTabs'

import { bindBrowserAudio, browserAudioPreferences } from './store'

export function createBrowserWebview(tabId: string, url: string, partition: string) {
  const view = document.createElement('webview')

  view.setAttribute('partition', partition)
  view.setAttribute('src', url)
  view.setAttribute('allowpopups', '')
  view.setAttribute(
    'webpreferences',
    browserAudioPreferences(tabId, agentWebviewPreferences(tabId)),
  )
  view.style.cssText = 'width:100%;height:100%;display:flex'
  let guestId: number | undefined
  const onReady = () => {
    guestId = view.getWebContentsId()
  }

  view.addEventListener('dom-ready', onReady)
  const unbind = bindBrowserAudio(tabId, view, {
    applyToPopups: (muted) => {
      if (guestId !== undefined) window.api.mexericaSetBrowserPopupAudio?.(guestId, muted)
    },
    observeAudible: (update) =>
      window.api.onMexericaBrowserAudibility?.((id, audible) => {
        if (id === guestId) update(audible)
      }),
  })

  return {
    view,
    detachAudio: () => {
      unbind()
      view.removeEventListener('dom-ready', onReady)
    },
  }
}
