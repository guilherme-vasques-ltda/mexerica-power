import { Quote } from 'lucide-react'

import { t } from '../../../i18n'

import { AtlasMentionInline } from './messageInline'
import { MemberMention } from './messageMentions'
import { AGENT_MENTION, AGENT_REFERENCE, MENTION_HREF } from './messageMentionText'

import type { ReactNode } from 'react'
import { isAppWebUrl } from '../../../lib/webBaseUrl'

// The composer serializes mention chips back to their raw Nuphos URL, so by the
// time a sent message reaches the transcript it's plain text. GFM autolinks the
// bare URL; this hook swaps the resulting anchor for the same chip the composer
// used (returning null keeps the default anchor for everything else).
// Only bare autolinks should become chips; leave explicit `[label](url)`
// markdown links alone so user-authored link text is preserved.
export function flattenLinkText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flattenLinkText).join('')
  if (typeof node === 'object' && 'props' in node) {
    return flattenLinkText((node as { props?: { children?: ReactNode } }).props?.children)
  }

  return ''
}

export function renderAtlasMentionLink(
  href: string,
  children: ReactNode,
  onOpen?: (href: string) => boolean,
): ReactNode | null {
  if (!isAppWebUrl(href)) return null
  if (flattenLinkText(children).trim() !== href) return null

  return <AtlasMentionInline url={href} onOpen={onOpen} />
}

/** The `renderLink` half: a mention link becomes the person, or the chat's agent, it names. */
export function renderMemberMentionLink(
  href: string,
  children: ReactNode,
  teamId?: string,
): ReactNode | null {
  if (!href.startsWith(MENTION_HREF)) return null
  let userId: string

  try {
    userId = decodeURIComponent(href.slice(MENTION_HREF.length))
  } catch {
    return null
  }

  if (!userId) return null
  if (userId.startsWith(AGENT_REFERENCE)) {
    const name = flattenLinkText(children).replace(/^@/, '')

    // A Bot the post only cited: quieter than one it woke, and marked so, not by color alone.
    return (
      <span
        className="inline-flex items-baseline gap-0.5 rounded px-0.5 font-medium text-secondary bg-surface-sunken"
        title={t('Mention {name} as context only', { name })}
      >
        <Quote size={10} aria-hidden className="shrink-0 self-center" />
        {children}
      </span>
    )
  }

  return userId.startsWith(AGENT_MENTION) ? (
    // inline-block, as the person's chip lays out: it is a button.
    <span className="inline-block rounded px-0.5 font-medium text-primary bg-state-selected">
      {children}
    </span>
  ) : (
    <MemberMention teamId={teamId} userId={userId}>
      {children}
    </MemberMention>
  )
}
