import disposable from './disposable-email-domains.json' with { type: 'json' }

// Free mailbox providers missing from the upstream list: Brazilian ones, regional
// variants of the big providers, and temporary-mail services the list lacks.
const EXTRA_PUBLIC_EMAIL_DOMAINS = [
  'bol.com.br',
  'uol.com.br',
  'terra.com.br',
  'ig.com.br',
  'globo.com',
  'globomail.com',
  'r7.com',
  'zipmail.com.br',
  'oi.com.br',
  'yahoo.com.br',
  'hotmail.com.br',
  'outlook.com.br',
  'live.com.br',
  'gmail.com.br',
  'msn.com.br',
  'hotmail.co.uk',
  'hotmail.fr',
  'hotmail.de',
  'hotmail.it',
  'hotmail.es',
  'live.co.uk',
  'live.fr',
  'live.de',
  'live.it',
  'live.nl',
  'outlook.fr',
  'outlook.de',
  'outlook.es',
  'outlook.it',
  'outlook.pt',
  'outlook.jp',
  'outlook.co.uk',
  'yahoo.co.uk',
  'yahoo.fr',
  'yahoo.de',
  'yahoo.es',
  'yahoo.it',
  'yahoo.ca',
  'yahoo.com.mx',
  'yahoo.com.ar',
  'yahoo.in',
  'ymail.com',
  'rocketmail.com',
  'icloud.com.br',
  'proton.com',
  'tempmail.com',
  'temp-mail.org',
  'tememail.com',
  'tempail.com',
  'guerrillamail.com',
  '10minutemail.com',
]

// Brands that sell mailboxes under many country domains (yahoo.com.au, hotmail.nl,
// gmx.at, outlook.sa...). Any registrable domain with one of these as its name is public.
const PUBLIC_PROVIDER_BRANDS = new Set([
  'gmail',
  'googlemail',
  'yahoo',
  'ymail',
  'rocketmail',
  'hotmail',
  'outlook',
  'live',
  'msn',
  'gmx',
  'aol',
  'icloud',
  'protonmail',
  'yandex',
])

const MORE_PUBLIC_EMAIL_DOMAINS = [
  'tuta.com',
  'tutamail.com',
  'tutanota.de',
  'keemail.me',
  'mailfence.com',
  'posteo.de',
  'posteo.net',
  'mailbox.org',
  'runbox.com',
  'hushmail.com',
  'disroot.org',
  'riseup.net',
  'startmail.com',
  'ctemplar.com',
  'kolabnow.com',
  'lycos.com',
  'inbox.com',
  'aim.com',
  'bellsouth.net',
  'earthlink.net',
  'juno.com',
  'netzero.net',
  'charter.net',
  'optonline.net',
  'shaw.ca',
  'rogers.com',
  'sympatico.ca',
  'bigpond.com',
  'optusnet.com.au',
  'telus.net',
  'ukr.net',
  'i.ua',
  'meta.ua',
  '21cn.com',
  '188.com',
  'tom.com',
  'nate.com',
  'rediff.com',
  'indiatimes.com',
  'sify.com',
  'centrum.cz',
  'email.cz',
  'seznam.cz',
  'volny.cz',
  'azet.sk',
  'zoznam.sk',
  'citromail.hu',
  'freemail.hu',
  'sapo.pt',
  'iol.pt',
  'bluewin.ch',
  'terra.es',
  'telefonica.net',
  'ya.ru',
  'pobox.com',
  'fastmail.fm',
  'eclipso.de',
  'arcor.de',
  'online.de',
  '1und1.de',
  'sina.com.cn',

  'web.de',
  't-online.de',
  'freenet.de',
  'orange.fr',
  'free.fr',
  'wanadoo.fr',
  'laposte.net',
  'libero.it',
  'virgilio.it',
  'tiscali.it',
  'seznam.cz',
  'wp.pl',
  'o2.pl',
  'interia.pl',
  'onet.pl',
  'abv.bg',
  'rambler.ru',
  'bk.ru',
  'list.ru',
  'inbox.ru',
  'rediffmail.com',
  'comcast.net',
  'verizon.net',
  'att.net',
  'sbcglobal.net',
  'btinternet.com',
  'cox.net',
  'zoho.eu',
  'mail.com',
  'email.com',
  'gmx.at',
  'gmx.ch',
]

const SECOND_LEVELS = new Set(['com', 'co', 'net', 'org', 'ne', 'or'])

const BLOCKED_DOMAINS = new Set<string>([
  ...EXTRA_PUBLIC_EMAIL_DOMAINS,
  ...MORE_PUBLIC_EMAIL_DOMAINS,
  ...disposable.domains,
])

// Country codes that really sell registrations under com/co/net/org (yahoo.com.au, live.co.uk).
const SECOND_LEVEL_COUNTRIES = new Set([
  'ar',
  'au',
  'br',
  'cn',
  'co',
  'hk',
  'id',
  'il',
  'in',
  'jp',
  'kr',
  'mx',
  'my',
  'nz',
  'pe',
  'ph',
  'pk',
  'pl',
  'sa',
  'sg',
  'th',
  'tr',
  'tw',
  'ua',
  'uk',
  'vn',
  'za',
  've',
  'eg',
  'ng',
  'bd',
])

const COUNTRY_TLD = /^[a-z]{2}$/

// What may follow a provider brand: com, net, a country code, or a second level plus a country code.
function isBrandSuffix(rest: string[]): boolean {
  const [first = '', second = ''] = rest

  if (rest.length === 1) return first === 'com' || first === 'net' || COUNTRY_TLD.test(first)
  if (rest.length === 2) return SECOND_LEVELS.has(first) && SECOND_LEVEL_COUNTRIES.has(second)

  return false
}

/** True when the domain, or any parent domain of it, is a public or disposable mail provider. */
export function isMexericaPublicEmailDomain(
  domain: string,
  baseDomains: ReadonlySet<string>,
): boolean {
  const labels = domain.toLowerCase().split('.')
  const brandMatches = labels.some(
    (label, index) => PUBLIC_PROVIDER_BRANDS.has(label) && isBrandSuffix(labels.slice(index + 1)),
  )

  if (brandMatches) return true

  for (let i = 0; i < labels.length - 1; i += 1) {
    const candidate = labels.slice(i).join('.')

    if (baseDomains.has(candidate) || BLOCKED_DOMAINS.has(candidate)) return true
  }

  return false
}
