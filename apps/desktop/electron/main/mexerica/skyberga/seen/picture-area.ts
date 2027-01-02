// What of a window may be in the picture that goes to the AI of the conversation. In doubt there is
// no picture: what is not known cannot be covered.
import { isBrowserApp } from '../../../../mexerica/own-desktop.ts'
import { showsTotal } from '../amount.ts'
import { asksPassword } from '../browser-content.ts'
import { asksCard } from '../confirm-policy.ts'
import { bank, matchesProtectedApp, normalize } from '../surface-policy.ts'

import type { Bounds } from '../../../../../../../packages/skyberga/src/v1.2.ts'
import type { AxSnapshot } from '../ax-resolver.ts'

/** Apps whose window is the screen of another computer: nothing in it can be told apart. */
const OTHER_COMPUTERS = [
  'com.apple.ScreenSharing',
  'com.apple.RemoteDesktop',
  'com.microsoft.rdc',
  'com.teamviewer',
  'com.philandro.anydesk',
  'com.carriez.rustdesk',
  'com.realvnc',
  'com.citrix',
  'com.vmware',
  'com.omnissa',
  'com.parallels',
  'com.utmapp.UTM',
  'org.virtualbox',
]
const CODE =
  /\b(?:one[- ]time|otp|2fa|verification code|security code|passcode|codigo de (?:verificacao|seguranca|acesso|uso unico)|codigo de un solo uso)\b/u
const HUMAN = /captcha|turnstile|\b(?:not a robot|nao sou um robo|no soy un robot)\b/u
const FIELD = /^AX(?:TextField|TextArea|ComboBox)$/

function within(area: Bounds, window: Bounds): Bounds | null {
  const x = Math.max(area.x, window.x)
  const y = Math.max(area.y, window.y)
  const width = Math.min(area.x + area.width, window.x + window.width) - x
  const height = Math.min(area.y + area.height, window.y + window.height) - y

  return width > 0 && height > 0 ? { x, y, width, height } : null
}

/** The window, or only the page of a browser. Null when no picture of it may be taken. */
export function pictureArea(snapshot: AxSnapshot): Bounds | null {
  const { nodes, windowFrame, appName, bundleId, windowTitle, site } = snapshot

  if (snapshot.cut || !snapshot.frontmost || !bundleId || !nodes.length) return null
  if (matchesProtectedApp(OTHER_COMPUTERS, { appName, bundleId })) return null
  if (asksPassword(snapshot) || nodes.some(({ role }) => role === 'AXSecureTextField')) return null
  if (asksCard(nodes) || bank.test(normalize([appName, windowTitle, site].join(' ')))) return null
  const named = nodes.map(({ role, label, title, description }) => ({
    role,
    texts: [label, title, description].flatMap((text) => text || []),
  }))
  const texts = named.flatMap((node) => node.texts)

  if (showsTotal(texts) || texts.some((text) => HUMAN.test(normalize(text)))) return null
  if (named.some((node) => FIELD.test(node.role) && CODE.test(normalize(node.texts.join(' ')))))
    return null
  if (!isBrowserApp({ bundleId, name: appName })) return windowFrame
  // The tabs and the address tell what else is open. A page inside the page comes after it.
  const page = nodes.find(({ role }) => role === 'AXWebArea')

  return page?.frame ? within(page.frame, windowFrame) : null
}
