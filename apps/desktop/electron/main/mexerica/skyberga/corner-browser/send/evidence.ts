import { careOf } from '../../careful-labels.ts'
import { sendsForm } from '../../form-buttons.ts'
import { paysNow } from '../../pay-labels.ts'
import { ADDRESSEE, MESSAGE } from '../../recipient-labels.ts'
import { plain } from '../../recipient.ts'
import { holdsSecret, namesSecret } from '../../saved/secrets.ts'
import { webDestination } from '../destination.ts'
import type { WebContents } from 'electron'

type Field = { name: string; label: string; value: string; kind: string }
type Facts = { action: string; label: string; title: string; context: string; entries: Field[] }
export type MessageEvidence = { url: URL; recipient: string; message: string; body: string }

const WORLD = 1104
const MAX_MESSAGE = 4000
const MAX_RECIPIENT = 320
const SENSITIVE = [
  /invit|convit|zugang|berechtigung|einlad|compart|share|permiss|partag|freigab/iu,
  /approv|aprov|aprob|valid[ea]|genehmig|assin|signature|firmar|unterschreib/iu,
  /passwd|password|senha|contrase[nñ]a|passwort|passphrase|mot de passe|reset|redefin|restablec/iu,
  /amount|card|valor|cart[aã]o|tarjeta|montant|carte|betrag|karte|transfer/iu,
  /subscri|abonnement|cancel|k[üu]ndig|resili|refund|donat|donaci|doa[çc]|spend/iu,
  /(?:change|alterar|update)[-_ ]email|cambiar[-_ ]correo|email[-_ ]wechsel/iu,
]
const sensitive = (text: string) => SENSITIVE.some((pattern) => pattern.test(text))
const namesAddressee = (name: string) => ADDRESSEE.test(plain(name))
const namesMessage = (name: string) => MESSAGE.test(plain(name))
const MESSAGE_TITLES = new Set([
  'mensagem',
  'nova mensagem',
  'enviar mensagem',
  'responder',
  'message',
  'new message',
  'send message',
  'reply',
  'mensaje',
  'nuevo mensaje',
  'enviar mensaje',
  'nouveau message',
  'envoyer un message',
  'répondre',
  'nachricht',
  'neue nachricht',
  'nachricht senden',
  'antworten',
])
const FORM_TOKENS = new Set([
  'csrf',
  '_csrf',
  'csrf_token',
  'csrfmiddlewaretoken',
  '__requestverificationtoken',
  '_token',
  'authenticity_token',
  'utf8',
])
const CONFIRM_CONTROLS = new Set(['submit', 'send', 'enviar'])
const OTHER_PAGE = [
  /\b(?:access|acesso|acceso|accès|zugang|grant|owner|member|membro|miembro|membre|mitglied|role)(?:s|er)?\b/u,
  /\b(?:account|conta|cuenta|compte|order|pedido|commande|bestellung|bill|billing)(?:s|en)?\b|\bkonto/u,
  /\b(?:pay|pix|payment|pagamento|pago|paiement|zahlung|fund|membership|admin|bid|vote)(?:s|en)?\b/u,
  /\b(?:close|encerrar|cerrar|fermer|leave|sair|salir|quitter|baja|promote|terminate|ban)s?\b/u,
]

const PAGE_FORM = String.raw`async (kind, named) => {
  const root = globalThis
  const visible = (node) => node.checkVisibility({ opacityProperty:true, visibilityProperty:true }) &&
    node.getClientRects().length > 0
  const normalize = (text) => text.normalize('NFKC').replace(/\s+/gu,' ').trim().toLowerCase()
  const labelOf = (node) => node.getAttribute('aria-label') ||
    [...(node.labels ?? [])].map(label => label.textContent).join(' ').trim()
  const titleOf = (form) => form.getAttribute('aria-label') ||
    form.querySelector('fieldset > legend, :scope > h1, :scope > h2, :scope > h3')?.textContent?.trim() ||
    form.getAttribute('name') || ''
  const buttonLabel = (button) => button.getAttribute('aria-label') ||
    (button instanceof HTMLInputElement ? button.value : button.textContent ?? '')
  if (!document.body || document.querySelector('iframe, frame, portal, fencedframe') ||
      document.forms.length > 32) return null
  const hidden = (form) => JSON.stringify([...form.elements].flatMap(field =>
    field instanceof HTMLInputElement && field.type === 'hidden' && !field.matches(':disabled')
      ? [[field.name, field.value]] : []
  ))
  if (kind === 'baseline') {
    root.cornerSendForms ??= new WeakMap()
    for (const form of document.forms) {
      if (form.elements.length <= 40 && !root.cornerSendForms.has(form))
        root.cornerSendForms.set(form, hidden(form))
    }
    return true
  }
  if (!navigator.serviceWorker || await navigator.serviceWorker.getRegistration()) return null
  const buttons = [...document.querySelectorAll('button,input[type=submit]')].filter(button =>
    button.type === 'submit' && button.form && !button.matches(':disabled') && visible(button) &&
    (kind === 'press' ? button === root.cornerSendButton :
      !named || normalize(buttonLabel(button)) === normalize(named))
  )
  if (kind === 'prepare') root.cornerSendButton = buttons.length === 1 ? buttons[0] : null
  if (buttons.length !== 1 || buttons[0] !== root.cornerSendButton) return null
  const button = buttons[0], form = button.form
  if (form.elements.length > 40 || hidden(form) !== root.cornerSendForms?.get(form)) return null
  const target = button.getAttribute('formtarget') ?? form.getAttribute('target')
  const method = button.getAttribute('formmethod') ?? form.method
  const encoding = button.getAttribute('formenctype') ?? form.enctype
  const action = button.hasAttribute('formaction') ? button.formAction : form.action
  if ((target && target !== '_self') || method.toLowerCase() !== 'post' ||
      encoding !== 'application/x-www-form-urlencoded' ||
      (form.acceptCharset && normalize(form.acceptCharset) !== 'utf-8') ||
      form.matches(':invalid')) return null
  const entries = []
  for (const field of form.elements) {
    if (field === button) {
      if (field.name) entries.push({ name:field.name, label:'', value:field.value, kind:'submit' })
      continue
    }
    if (field.matches(':disabled') || field.type === 'submit' || field.type === 'button' ||
        field instanceof HTMLFieldSetElement || field instanceof HTMLOutputElement) continue
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return null
    if (!['hidden','text','email','textarea'].includes(field.type)) return null
    if (!field.name || field.name.length > 100 || field.value.length > 8192 ||
        (field.type !== 'hidden' && !visible(field))) return null
    entries.push({ name:field.name, label:labelOf(field), value:field.value, kind:field.type })
  }
  const fact = { action, label:buttonLabel(button), title:titleOf(form), context:document.title, entries }
  if (kind === 'press') {
    if (JSON.stringify(fact) !== named) return null
    setTimeout(() => {
      if (button.isConnected && button.form === form && hidden(form) === root.cornerSendForms?.get(form))
        button.click()
    }, 0)
    return true
  }
  return fact
}`

const lineBreaks = (value: string) => value.replace(/\r\n|\r|\n/gu, '\r\n')
const safeVisible = (text: string, max: number) =>
  text.trim().length > 0 &&
  text.length <= max &&
  !/[\p{Cc}\p{Cf}]/u.test(text.replace(/[\t\r\n]/gu, ''))

export function messageEvidence(facts: Facts, page: URL): MessageEvidence | null {
  const url = webDestination(facts.action)
  const name = plain(facts.label)
  let path: string

  try {
    const spaced = decodeURIComponent(url?.pathname ?? '').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')

    path = plain(spaced).replace(/[-_.]/gu, ' ')
  } catch {
    return null
  }
  const scope = [name, facts.title, facts.context, path].map(plain).join(' ')
  const care = careOf(scope)

  if (
    !url ||
    url.origin !== page.origin ||
    url.search ||
    url.hash ||
    !sendsForm(name) ||
    !careOf(name).sends ||
    !MESSAGE_TITLES.has(plain(facts.title)) ||
    care.pays ||
    care.deletes ||
    care.trashes ||
    care.signs ||
    paysNow(scope, true) ||
    sensitive(scope) ||
    OTHER_PAGE.some((pattern) => pattern.test(`${plain(facts.context)} ${path}`))
  )
    return null
  const messages = []
  const recipients = []
  const content = new URLSearchParams()

  for (const { name: field, label, value, kind } of facts.entries) {
    if (content.has(lineBreaks(field))) return null
    if (kind === 'hidden') {
      if (label || !FORM_TOKENS.has(field.toLowerCase())) return null
      content.append(field, lineBreaks(value))

      continue
    }
    if (namesSecret(`${field} ${label}`) || sensitive(`${field} ${label}`)) return null
    if (kind === 'submit' && (!CONFIRM_CONTROLS.has(field) || value !== facts.label.trim()))
      return null
    content.append(lineBreaks(field), lineBreaks(value))
    if (kind === 'submit' || !value) continue
    if (namesAddressee(label) && safeVisible(value, MAX_RECIPIENT)) recipients.push(value)
    else if (namesMessage(label) && safeVisible(value, MAX_MESSAGE) && !holdsSecret(value))
      messages.push(value)
    else return null
  }
  if (messages.length !== 1 || !recipients.length) return null
  const message = messages[0]
  const recipient = recipients.join('\n')

  if (!message || recipient.length > MAX_RECIPIENT) return null

  return { url, message, recipient, body: content.toString() }
}

export function createMessageReader(page: WebContents) {
  const run = (mode: string, value: string) =>
    page.executeJavaScriptInIsolatedWorld(WORLD, [
      { code: `(${PAGE_FORM})(${JSON.stringify(mode)},${JSON.stringify(value)})` },
    ])

  return {
    baseline: () => run('baseline', '').catch(() => null),
    async prepare(name: string, current: () => boolean) {
      const url = webDestination(page.getURL())
      const frame = page.mainFrame

      if (!url || !current()) return null
      try {
        const facts = (await run('prepare', name)) as Facts | null

        if (!facts || !current() || page.mainFrame !== frame || page.getURL() !== url.href)
          return null
        const evidence = messageEvidence(facts, url)

        if (!evidence) return null

        return {
          evidence,
          frame,
          url,
          press: async () => current() && (await run('press', JSON.stringify(facts))) === true,
        }
      } catch {
        return null
      }
    },
  }
}
