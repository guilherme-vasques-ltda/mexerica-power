import { chrome } from '../../../chrome-extension/chrome-api.ts'
import { ControlBanner } from '../../../chrome-extension/control-banner.ts'

const banner = new ControlBanner()

chrome.runtime.onMessage.addListener((input, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab || !input || typeof input !== 'object') return
  const { phase, marker } = input as { phase?: string; marker?: string }

  if (window !== window.top || typeof marker !== 'string' || location.hostname !== '127.0.0.1')
    return reply(false)
  if (phase === 'mark') {
    banner.mount(() => banner.release())
    return reply(banner.prove(marker))
  }
  if (phase === 'confirm') {
    const proved = banner.proved(marker)

    banner.release()
    return reply(proved)
  }
})
