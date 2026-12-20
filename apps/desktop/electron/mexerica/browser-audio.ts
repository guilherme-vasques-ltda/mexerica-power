import { BROWSER_TAB_MUTED_PREF } from '../../shared/mexerica/browser-audio.ts'

import { isWebviewGuestOfHost } from './browser-adblock-preattach.ts'
import { parseAgentTabToken } from './browser-adblock-rules.ts'

import type { WebContents } from 'electron'

type AudioContents = Pick<
  WebContents,
  'isDestroyed' | 'isAudioMuted' | 'setAudioMuted'
> & {
  getType(): string
  hostWebContents: object | null
  session: object
  once(event: 'destroyed', listener: () => void): unknown
}

type Created = (event: unknown, contents: AudioContents) => void
type AppEvents = {
  on(event: 'web-contents-created', listener: Created): unknown
  off(event: 'web-contents-created', listener: Created): unknown
}

type BotAudio = { root: AudioContents; popups: Set<AudioContents> }
const botAudio = new WeakMap<AudioContents, BotAudio>()

export function markBotBrowserAudio(contents: AudioContents, muted = true): void {
  if (botAudio.has(contents) || contents.isDestroyed()) return
  botAudio.set(contents, { root: contents, popups: new Set() })
  contents.setAudioMuted(muted)
}

export function prepareBrowserGuestAudio(
  app: AppEvents,
  host: object,
  session: object,
  event: { defaultPrevented?: boolean },
  preferences: string | undefined,
): void {
  const bot = parseAgentTabToken(preferences) !== null
  const saved = preferences
    ?.split(',')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${BROWSER_TAB_MUTED_PREF}=`))
  const muted = saved === `${BROWSER_TAB_MUTED_PREF}=yes` || (bot && saved !== `${BROWSER_TAB_MUTED_PREF}=no`)

  if ((!bot && !muted) || event.defaultPrevented) return
  const cleanup = () => app.off('web-contents-created', onCreated)
  const onCreated: Created = (_event, guest) => {
    if (guest.session !== session || !isWebviewGuestOfHost(guest, host)) return
    cleanup()
    if (event.defaultPrevented || guest.isDestroyed()) return
    if (bot) markBotBrowserAudio(guest, muted)
    else guest.setAudioMuted(true)
  }

  app.on('web-contents-created', onCreated)
  queueMicrotask(cleanup)
}

export function followBrowserPopupAudio(opener: AudioContents, popup: AudioContents): void {
  const group = botAudio.get(opener)

  if (!group || botAudio.has(popup) || popup.session !== group.root.session) return
  if (popup.isDestroyed() || group.root.isDestroyed()) return
  popup.setAudioMuted(group.root.isAudioMuted())
  botAudio.set(popup, group)
  group.popups.add(popup)
  popup.once('destroyed', () => {
    group.popups.delete(popup)
    botAudio.delete(popup)
  })
}

export function setBrowserPopupAudio(
  sender: object,
  contents: AudioContents | undefined,
  muted: unknown,
): boolean {
  if (typeof muted !== 'boolean' || !contents || contents.isDestroyed()) return false
  const group = botAudio.get(contents)

  if (group?.root !== contents || !isWebviewGuestOfHost(contents, sender)) return false
  if (contents.isAudioMuted() !== muted) contents.setAudioMuted(muted)
  for (const popup of group.popups) {
    if (!popup.isDestroyed()) popup.setAudioMuted(muted)
  }

  return true
}
