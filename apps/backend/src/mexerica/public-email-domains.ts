import { isMexericaDisposableEmailDomain } from './disposable-email'

// Free mailbox providers missing from the upstream list: Brazilian ones, regional
// variants of the big providers.
const EXTRA_PUBLIC_EMAIL_DOMAINS = [
  'proton.com',
  'icloud.com.br',
  'oi.com.br',
  'zipmail.com.br',
  'bol.com.br',
  'uol.com.br',
  'terra.com.br',
  'ig.com.br',
  'globo.com',
  'globomail.com',
  'r7.com',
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
  'protonmail',
  'yandex',
])

const MORE_PUBLIC_EMAIL_DOMAINS = [
  'engineer.com',
  'consultant.com',
  'myfastmail.com',
  '123mail.org',
  'accountant.com',
  'techie.com',
  'post.com',
  'usa.com',
  'europe.com',
  'asia.com',
  'writeme.com',
  'dr.com',
  'doctor.com',
  'lawyer.com',
  'journalist.com',
  'musician.com',
  'artist.com',
  'chemist.com',
  'workmail.com',
  'cheerful.com',
  'contractor.net',
  'fastmail.cn',
  'fastmail.co.uk',
  'fastmail.com.au',
  'fastmail.de',
  'fastmail.es',
  'fastmail.im',
  'fastmail.in',
  'fastmail.jp',
  'fastmail.mx',
  'fastmail.net',
  'fastmail.nl',
  'fastmail.org',
  'fastmail.se',
  'fastmail.to',
  'fastmail.tw',
  'fastmail.us',
  '150mail.com',
  '2trom.com',
  'ftml.net',
  'messagingengine.com',
  'sent.com',
  'internet-e-mail.com',
  'mail.org',
  'love.com',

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
  'centrum.cz',
  'email.cz',
  'seznam.cz',
  'volny.cz',
  'azet.sk',
  'zoznam.sk',
  'citromail.hu',
  'freemail.hu',
  'sapo.pt',
  'bluewin.ch',
  'telefonica.net',
  'ya.ru',
  'pobox.com',
  'fastmail.fm',
  'eclipso.de',
  'arcor.de',
  'online.de',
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

const BLOCKED_DOMAINS = new Set<string>([
  ...EXTRA_PUBLIC_EMAIL_DOMAINS,
  ...MORE_PUBLIC_EMAIL_DOMAINS,
])

const COUNTRY_TLD = /^[a-z]{2}$/

// What may follow a provider brand: com, net, a country code, or one more label plus a country code (com.br, co.uk).
function isBrandSuffix(rest: string[]): boolean {
  const last = rest.at(-1) ?? ''

  if (rest.length === 1) return last === 'com' || last === 'net' || COUNTRY_TLD.test(last)

  return rest.length === 2 && COUNTRY_TLD.test(last)
}

/** True when the domain, or any parent domain of it, is a public or disposable mail provider. */
export function isMexericaPublicEmailDomain(
  domain: string,
  baseDomains: ReadonlySet<string>,
): boolean {
  if (isMexericaDisposableEmailDomain(domain)) return true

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
