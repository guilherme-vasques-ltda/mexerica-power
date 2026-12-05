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

const BLOCKED_DOMAINS = new Set<string>([...EXTRA_PUBLIC_EMAIL_DOMAINS, ...disposable.domains])

/** True when the domain, or any parent domain of it, is a public or disposable mail provider. */
export function isMexericaPublicEmailDomain(
  domain: string,
  baseDomains: ReadonlySet<string>,
): boolean {
  const labels = domain.toLowerCase().split('.')

  for (let i = 0; i < labels.length - 1; i += 1) {
    const candidate = labels.slice(i).join('.')

    if (baseDomains.has(candidate) || BLOCKED_DOMAINS.has(candidate)) return true
  }

  return false
}
