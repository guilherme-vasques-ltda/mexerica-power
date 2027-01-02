// What of a window may be in the picture that goes to the AI of the conversation. In doubt there is
// no picture: what is not known cannot be covered.
import { isBrowserApp } from '../../../../mexerica/own-desktop.ts'
import { showsTotal } from '../amount.ts'
import { asksPassword } from '../browser-content.ts'
import { asksCard, confirmReason } from '../confirm-policy.ts'
import { holdsSecret, namesSecret } from '../saved/secrets.ts'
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
const ROBOT = /captcha|turnstile|\b(?:robot|robo)\b/u
const HUMAN = /\b(?:you are|you're|i am|i'm|voce e|sou|eres|es|soy) (?:a )?human[oa]?\b/u
const testsPerson = (text: string) => ROBOT.test(text) || HUMAN.test(text)
/** A colour, as an app of drawing writes it, is no secret. Of digits only, just a grey: "#482913" may be a code. */
const COLOUR = /(?<![\p{L}\p{N}#])#(?:(?=\d*[a-f])[0-9a-f]{6}|(\d\d)\1\1)(?![\p{L}\p{N}])/giu
const plainCode = (text: string) => text.replace(COLOUR, '').replace(/#(?=\d)/gu, '')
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
  if (confirmReason({ appName, bundleId, windowTitle, url: site })) return null
  // A page inside the page may be of another site, and may not have been read.
  if (nodes.filter(({ role }) => role === 'AXWebArea').length > 1) return null
  const named = nodes.map(({ role, label, title, description }) => ({
    role,
    texts: [label, title, description].flatMap((text) => text || []),
  }))
  const texts = named.flatMap((node) => node.texts)

  if (
    showsTotal(texts) ||
    texts.some((text) => testsPerson(normalize(text)) || holdsSecret(plainCode(text)))
  )
    return null
  // A field with no name goes by the text before it.
  const asksSecret = named.some(
    ({ role, texts: own }, at) =>
      FIELD.test(role) && namesSecret((own.length ? own : (named[at - 1]?.texts ?? [])).join(' ')),
  )

  if (asksSecret) return null
  if (!isBrowserApp({ bundleId, name: appName })) return windowFrame
  // The tabs and the address tell what else is open. A page inside the page comes after it.
  const page = nodes.find(({ role }) => role === 'AXWebArea')

  return page?.frame ? within(page.frame, windowFrame) : null
}
