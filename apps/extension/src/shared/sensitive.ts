// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** What may stand between two words of a field name: `num_cartao`, `numCartao`, "Nº do cartão". */
const GAP = String.raw`[\s_.\-]*`
const OF = String.raw`${GAP}(?:(?:de|do|da|del|deste|seu|su|tu)${GAP}){0,2}(?:la${GAP})?`
/** Cards that pay for nothing. */
const OTHER_CARD = String.raw`(?!${OF}(?:sus(?![a-z])|nacional|sa[uú]de|sanitaria|fideli|puntos|embarque|ponto|transporte|presente|regalo|visita|postal|identi|residen))`
const CARD_WORD = String.raw`(?:cart[aã]o|tarjeta)${OTHER_CARD}`
const CODE_WORD = String.raw`c[oó]d(?:igo)?`
const SECURITY_CODE = String.raw`${CODE_WORD}${OF}seg(?:uran[cç]a|uridad)?(?![a-z])`

/** The number, date or code of a payment card. */
const CARD_NAMES = [
  'cvv',
  'cvc',
  String.raw`(?<![a-z])(?:csc|cvn)(?![a-z])`,
  String.raw`card${GAP}num`,
  String.raw`^[\W\d_]*${CARD_WORD}[\W\d_]*$`,
  String.raw`(?:n[uú]m(?:ero)?|nro|n[º°.]|d[ií]gitos|validade|venc[a-z]*|caducidad|fecha|${CODE_WORD})${OF}${CARD_WORD}`,
  String.raw`(?:cart[aã]o|tarjeta)${OF}(?:cr[eé]dito|d[eé]bito|banc[aá]ri|n[uú]m|nro|valid|venc|${CODE_WORD})`,
  SECURITY_CODE,
].join('|')

const SECRET_NAMES = [
  CARD_NAMES,
  // "Passenger", "passport" and "passageiro" are not passwords.
  String.raw`pass(?!a[dgjprst]|ei|eng|egg|port|ing|i[ov]|os?\b)`,
  'pwd',
  // "Desenhar" is not one either.
  String.raw`(?<!\bde)senha`,
  'contrase',
  // "Palabra clave" is a keyword, and "clave de producto" a product code.
  String.raw`(?<!palabras?${GAP})clave(?!l|${OF}(?:produ|art[ií]culo|cat[aá]|rastreo|cliente|lada|pa[ií]s|sat(?![a-z])|unidad|interbanc|elector|proveedor|sucursal|servicio|p[uú]blica))`,
  String.raw`(?:chave|llave)${OF}(?:privad|seguran|segurid|api(?![a-z]))`,
  // "Secretaria" is an office.
  'secret(?!a?r|ár)',
  'token',
  String.raw`(?:api|private)${GAP}key`,
  // "Hot products" is not a one-time code.
  'otp(?!ro|ri|ar|la|os)|2fa|(?<![a-z])mfa',
  String.raw`pin\b|(?<![a-z])pin(?![a-z])`,
  // "Cardápio" is a menu.
  'card(?!i[oó]|[aá]p|inal)',
  String.raw`(?:security|verification|one${GAP}time|auth(?:entication|orization)?)${GAP}code`,
  String.raw`${CODE_WORD}${OF}(?:verif(?!icador)|autentic|confirma|acesso|acceso|sms|whats|uso${GAP}[uú]nico|un${GAP}solo${GAP}uso|recebid|recibid|enviad|que${GAP}(?:te${GAP}|lhe${GAP})?envi)`,
].join('|')

/** What tells a field that holds a secret. Regular expression sources, since pages get them as text. */
export const FIELD_RULES = {
  autocomplete: 'current-password|new-password|one-time-code|cc-',
  names: SECRET_NAMES,
  card: CARD_NAMES,
  /** Protected only next to a card: a document or a product expires too. */
  expiry: String.raw`validade|vencimento|vencimiento|caducidad|expir|(?<![a-z])exp(?![a-z])|mm\s*/\s*(?:aa|yy)`,
  /** Protected only in a page that talks of a code it sent: a product or a coupon has one too. */
  bareCode: String.raw`^[\W\d_]*(?:(?:digite|informe|insira|ingresa|ingrese|introduce|escribe|o|el|seu|su|tu)\s+){0,3}c[oó]digo[\W\d_]*$`,
  codeSent: String.raw`\bsms\b|whatsapp|enviamos|verifica[cç]|verifique|verificar|autentica[cç]|(?:duas|dos) (?:etapas|pasos)|dois fatores|dos factores`,
}

export type FieldDescriptor = {
  tag?: string
  type?: string
  autocomplete?: string
  name?: string
  id?: string
  ariaLabel?: string
  placeholder?: string
  /** The name the page shows next to the field. */
  shown?: string
  /** It takes only digits or a few characters. */
  short?: boolean
  /** The text of its form. */
  around?: string
  /** Its form also asks for a card. */
  besideCard?: boolean
}

/**
 * Whether a field may hold a credential, a card or a one-time code. It also runs inside pages, so
 * it uses nothing from outside itself.
 */
export function holdsSecret(field: FieldDescriptor, rules: typeof FIELD_RULES): boolean {
  const type = (field.type ?? '').toLowerCase()

  if (type === 'password' || type === 'hidden') return true
  if (new RegExp(rules.autocomplete, 'i').test(field.autocomplete ?? '')) return true
  if (type === 'search') return false
  const names = [field.name, field.id, field.ariaLabel, field.placeholder, field.shown].flatMap(
    (name) => (name ? [name.normalize('NFC').replace(/([a-z\d])([A-Z])/g, '$1_$2')] : []),
  )
  const says = (rule: string) => names.some((name) => new RegExp(rule, 'i').test(name))

  if (says(rules.names)) return true
  if (says(rules.expiry) && field.besideCard) return true

  return (
    says(rules.bareCode) &&
    Boolean(field.short) &&
    new RegExp(rules.codeSent, 'i').test(field.around ?? '')
  )
}

export const isSensitiveField = (field: FieldDescriptor): boolean => holdsSecret(field, FIELD_RULES)

/** Redacts `value="..."` attributes on input/textarea snippets before leaving the page. */
export function sanitizeOuterHtmlSnippet(html: string, maxLen = 1200): string {
  const redacted = html
    .replace(/\bvalue\s*=\s*"[^"]*"/gi, 'value="[REDACTED]"')
    .replace(/\bvalue\s*=\s*'[^']*'/gi, "value='[REDACTED]'")
    .trim()

  return redacted.length > maxLen ? `${redacted.slice(0, maxLen)}…` : redacted
}

const MASK = '[REDACTED]'

/** Names whose value is a password, a key or a session. */
const KEY_NAME_RE =
  /passw|passphrase|pwd|senha|contrase[nñ]a|secret(?!ar)|token|(?:api|access|private|encryption|signing|subscription|account|master)[-_.]?key|authorization|cookie|credential|sess(?:ion)?[-_.]?id|csrf|xsrf|jwt|signature|client[-_.]?assertion|samlresponse|code[-_]?verifier|(?:^|[-_.])clave$|num(?:ero)?[-_.]?(?:d[eo][-_.]?)?(?:cart[aã]o|tarjeta)|cvv|cvc|card[-_.]?number|(?:^|[-_.])t?otp$/i
const SHORT_KEY_NAME_RE = /^(?:sid|sig|pin|pass)$/i
/** They say something of a key and are none: of what kind, until when. */
const ABOUT_KEYS_RE =
  /(?:type|count|limit|usage|expir\w*|expiry|[-_](?:in|at)|length|name|enabled|required|policy|ur[il])$/i
/** Their value may be only digits. */
const DIGITS_KEY_RE = /passw|pwd|senha|contrase|clave|pin$|cvv|cvc|card|cart|tarjeta|otp$/i

const holdsKey = (name: string) =>
  (KEY_NAME_RE.test(name) ||
    SHORT_KEY_NAME_RE.test(
      name
        .split(/[.[\]]+/)
        .filter(Boolean)
        .at(-1) ?? '',
    )) &&
  !ABOUT_KEYS_RE.test(name)

/** What is a key by its shape, wherever it is. */
const KEY_SHAPES: [RegExp, string][] = [
  [
    /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g,
    MASK,
  ],
  [/\beyJ[\w-]{8,}\.[\w-]+(?:\.[\w-]*)*/g, MASK],
  [
    /\b(?:sk|pk|rk|whsec)[-_][\w-]{16,}|\bgh[a-z]_\w{20,}|\bgithub_pat_\w{20,}|\bglpat-[\w-]{16,}|\bxox[a-z]-[\w-]{10,}|\bA[KS]IA[A-Z\d]{12,}|\bAIza[\w-]{20,}|\bxai-[\w-]{20,}|\bAQ\.[\w-]{20,}|\bya29\.[\w-]{10,}|(?<!\d)\d{6,}:[\w-]{30,}/g,
    MASK,
  ],
  // The password of an address of any kind, such as a database.
  [/\b([a-z][a-z\d+.-]{1,20}:\/\/[^\s:/@"'\\]{0,100}):[^\s/@"'\\]{1,200}@/gi, `$1:${MASK}@`],
  [/\b(Bearer\s+)[\w.~+/=-]{8,}/gi, `$1${MASK}`],
  [/(\bAuthorization\W{1,6}(?:Basic|Digest|Token|ApiKey)\s+)[^\r\n"'\\]+/gi, `$1${MASK}`],
]

const maskShapes = (text: string) =>
  KEY_SHAPES.reduce((masked, [shape, mask]) => masked.replace(shape, mask), text)

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** Long, in one piece, with digits and both cases: a key more likely than a name. */
const looksRandom = (value: string) =>
  /^[\w~=+-]{24,}$/.test(value) && /\d/.test(value) && /[a-z]/.test(value) && /[A-Z]/.test(value)
/** What comes after these in a path is a key, such as a link to choose another password. */
const KEY_PATH_RE =
  /reset|token|verif|invit|convite|confirm|activat|ativa|magic|recover|recupera|senha/i

/** A page chooses how long its addresses are, and how many it puts inside one another. */
const MAX_URL = 8000
const MAX_NESTED = 3

/** Masks the keys an address carries, and leaves the rest for whoever looks into an error. */
export function redactUrl(full: string, maxLen = 1000, depth = 0): string {
  const url = full.slice(0, MAX_URL)
  if (/^data:/i.test(url)) return url.slice(0, 64)
  const cut = url.search(/[?#]/)
  const path = (cut < 0 ? url : url.slice(0, cut))
    .replace(/^([a-z][a-z\d+.-]*:\/\/)[^/@]*@/i, `$1${MASK}@`)
    .split('/')
    .map((part, at, parts) => {
      const key = KEY_PATH_RE.test(parts[at - 1] ?? '') && /^(?=.*\d)[\w.~=-]{16,}$/.test(part)

      return key || looksRandom(decoded(part)) ? MASK : part
    })
    .join('/')
  const signsIn = /[?&#]state=/.test(url)
  const rest = (cut < 0 ? '' : url.slice(cut)).replace(
    /([?&#;])([^=&#;]+)=([^&#;]*)/g,
    (whole, mark: string, name: string, value: string) => {
      const plain = decoded(value)
      // A country or a product has a code too.
      const code = /^code$/i.test(name) && (signsIn || plain.length >= 16)

      if (!value) return whole
      if (code || /^(?:key|auth)$/i.test(name) || holdsKey(decoded(name)) || looksRandom(plain))
        return `${mark}${name}=${MASK}`

      return /^https?:\/\//i.test(plain)
        ? `${mark}${name}=${depth < MAX_NESTED ? encodeURIComponent(redactUrl(plain, 1000, depth + 1)) : MASK}`
        : whole
    },
  )

  return maskShapes(path + rest).slice(0, maxLen)
}

const ADDRESS_RE = /\bhttps?:\/\/[^\s"'<>\\`]+/gi
const COOKIE_LINE_RE = /^([ \t]*(?:set-)?cookie[ \t]*:[ \t]*)[^\r\n]+/gim
const ELEMENT_RE = /<([\w:.-]{2,64})((?:\s[^<>]*)?>)([^<]+)(?=<\/\1>)/g
const FIELD_TAG_RE = /<(?:input|meta)\b[^>]*>/gi
const NAMED_VALUE_RE =
  /("(?:name|key|field)"\s*:\s*"([^"\\]{2,64})"\s*,\s*"value"\s*:\s*)"(?:[^"\\]|\\.)*(?:"|$)/g
/** A name and its value: quoted, escaped, a list or bare, in JSON, code, a form or a log. */
const PAIR_RE =
  /(?<![\w\u00c0-\u017f.-])([\w\u00c0-\u017f.-]{2,64})((?:\\*["'])?\s*[:=]\s*)(\\+["'][^"'\\]*|"(?:[^"\\]|\\.)*(?:"|$)|'(?:[^'\\]|\\.)*(?:'|$)|\[[^\]{}]*(?:\]|$)|[^\s"',;&{}[\]<>\\]+)/g

function maskPair(whole: string, name: string, between: string, value: string): string {
  // A response may carry another one as text.
  if (!holdsKey(name))
    return value.includes('\\"') ? `${name}${between}${value.replace(PAIR_RE, maskPair)}` : whole
  if (value.includes(MASK)) return whole
  if (value.startsWith('[')) return `${name}${between}["${MASK}"]`
  const quote = /^(?:\\+["']|["'])/.exec(value)?.[0]

  if (quote) {
    const closed = value.length > quote.length && value.endsWith(quote)

    return `${name}${between}${quote}${MASK}${closed ? quote : ''}`
  }
  if (/^(?:true|false|null|undefined)$/.test(value)) return whole
  if (/^-?[\d.]+$/.test(value) && !DIGITS_KEY_RE.test(name) && !between.includes('=')) return whole
  // "token: expired" is news of a key, and not one.
  const word = /^[a-z]{1,11}[.!]?$/i.test(value) && !DIGITS_KEY_RE.test(name)

  if (word && !between.includes('=')) return whole

  return `${name}${between}${between.includes('"') ? `"${MASK}"` : MASK}`
}

/** Masks the secret of a form field or of a page setting written in HTML. */
function maskFieldTag(tag: string): string {
  const name = /\s(?:name|id|property)\s*=\s*["']?([^\s"'>]+)/i.exec(tag)?.[1] ?? ''
  const secret = holdsKey(name) || /\stype\s*=\s*["']?password/i.test(tag)

  return secret
    ? tag.replace(/(\s(?:value|content)\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, `$1"${MASK}"`)
    : tag
}

/** Masks passwords, keys and sessions inside a response or a console line. */
export function redactSecretsInText(input: string, maxLen = 12_000): string {
  // Longer than what goes out, so a value cut at the end is never in it.
  const masked = maskShapes(input.slice(0, maxLen * 4))
    .replace(ADDRESS_RE, (url) => redactUrl(url, Infinity))
    .replace(COOKIE_LINE_RE, `$1${MASK}`)
    .replace(FIELD_TAG_RE, maskFieldTag)
    .replace(ELEMENT_RE, (whole, name: string, rest: string) =>
      holdsKey(name) ? `<${name}${rest}${MASK}` : whole,
    )
    .replace(NAMED_VALUE_RE, (whole, before: string, name: string) =>
      holdsKey(name) ? `${before}"${MASK}"` : whole,
    )
    .replace(PAIR_RE, maskPair)

  return masked.length > maxLen ? `${masked.slice(0, maxLen)}…` : masked
}
