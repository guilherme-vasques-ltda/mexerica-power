// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseAtlasLink } from '../../../lib/atlasLinkMention'

// Pull plan references out of message text. The composer serializes a plan
// mention chip back to its Nuphos URL (`…/teams/T/plans/<n>`), so a sent
// message carries the URL as plain text; parse those out so we can render the
// referenced plan inline. Deduped by planId, first-seen order preserved.
const PLAN_MENTION_TRAILING_PUNCT = new Set(['.', ',', ';', ':', '!', '?', ']', ')', '>', '}'])

export function extractPlanMentions(text: string): { planId: string; teamId: string }[] {
  const out: { planId: string; teamId: string }[] = []
  const seen = new Set<string>()
  const re = /https:\/\/nuphos\.ai\/\S+/g
  let m: RegExpExecArray | null

  while ((m = re.exec(text)) !== null) {
    let urlEnd = m[0].length

    while (urlEnd > 0 && PLAN_MENTION_TRAILING_PUNCT.has(m[0][urlEnd - 1])) urlEnd--
    const url = m[0].slice(0, urlEnd)
    const target = parseAtlasLink(url)

    if (target?.type !== 'plan') continue
    if (seen.has(target.planId)) continue
    seen.add(target.planId)
    out.push({ planId: target.planId, teamId: target.teamId })
  }

  return out
}
