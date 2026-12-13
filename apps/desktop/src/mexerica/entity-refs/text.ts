// Live objects a post names (#6602), as words a person reads: the copy, the quoted reply and the
// schedule line show no internal address and speak the app's language.
import { outsideFences } from '../../components/agent/panel/messageMentionText.ts'
import { t } from '../../i18n/index.ts'

import type { ResolvedEntityRef } from '../../api/entity-ref-types.ts'

/** The schemes a post's object links come in: the upstream one, and ours. */
export const REF_SCHEME = '(?:nuphos|mexerica)'

const LINKED = new RegExp(`\\[([^\\[\\]]*)\\]\\(${REF_SCHEME}://[^)\\s]*\\)`, 'g')
const BARE = new RegExp(`<?${REF_SCHEME}://[\\w/-]*>?`, 'g')

/** A post's words with each object link as its label, and a bare object address left out. */
export function readableRefText(text: string): string {
  if (!/(?:nuphos|mexerica):\/\//.test(text)) return text

  return outsideFences(text, (prose) =>
    prose
      .replace(LINKED, '$1')
      .replace(BARE, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/ (?=[.,;:!?])/g, ''),
  )
}

type Trigger = Extract<ResolvedEntityRef, { accessible: true }>

/**
 * A schedule's words. The backend writes them in English, so another language shows the next
 * run in its own words, and nothing for a schedule with no next run.
 */
export function scheduleText(ref: Trigger, locale: string): string | undefined {
  if (locale === 'en') return ref.scheduleLabel
  if (ref.status !== 'active' || !ref.nextRunAt) return undefined
  const at = new Date(ref.nextRunAt)
  const day = at.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })

  return t('Next: {time}', { time: `${day}, ${time}` })
}
