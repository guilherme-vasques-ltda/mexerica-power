// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { destructive } from './surface-policy.ts'

export function isExecutionPage(value: string | null | undefined): boolean {
  if (!value || !URL.canParse(value)) return false
  const { protocol, hostname, pathname } = new URL(value)

  if (protocol !== 'http:' && protocol !== 'https:') return false
  const host = hostname.replace(/\.$/u, '')

  if (host === 'colab.research.google.com') return true
  const local =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '[::1]' ||
    /^127(?:\.\d{1,3}){3}$/u.test(host)

  return local && /\/(?:lab|notebooks|terminals)(?:\/|$)/u.test(pathname)
}

export function browserTextRisk(text: string): boolean {
  const prefix = /^\s*javascript:/iu

  return (
    destructive(text) ||
    prefix.test(text.replace(/[\t\r\n]/gu, '')) ||
    text.split(/[\r\n]/u).some((line) => prefix.test(line.replace(/\t/gu, '')))
  )
}
