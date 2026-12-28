import { bool, optional } from './env'

/**
 * Pages a person publishes at mexerica.page (MEP-2205), through a gateway only this server calls.
 * On by default, with a switch to turn it off, but it needs the gateway's HTTPS address and its
 * key, so a server without them never offers it.
 */
export function mexericaPagesConfig() {
  const url = URL.parse(optional('MEXERICA_PAGES_URL') ?? '')
  const key = optional('MEXERICA_PAGES_KEY')

  return bool('MEXERICA_PAGES', true) && url?.protocol === 'https:' && key
    ? { url: url.origin, key }
    : null
}

export type MexericaPagesSettings = ReturnType<typeof mexericaPagesConfig>
