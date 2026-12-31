// The page's Markdown as the app already draws it, with the book's own links.
import clsx from 'clsx'
import { useCallback, useMemo } from 'react'

import { openInApp } from '../../../app/workspace/openInApp'
import { MessageResponse } from '../../../components/agent/MessageResponse'

import { wikiPageHref, wikiPageOfHref } from './address'
import { rewriteWikiLinks, textOnlyImages } from './book-text'

import type { WikiPage } from '../../../../shared/mexerica/project-wiki.ts'

export function WikiMarkdown({
  text,
  pages,
  teamId,
  projectId,
  onOpenPage,
  onOpenNuphosLink,
  className,
}: {
  text: string
  pages: WikiPage[]
  teamId: string
  projectId: string
  onOpenPage: (pageId: string) => void
  onOpenNuphosLink?: (href: string, beside?: boolean) => boolean
  className?: string
}) {
  const markdown = useMemo(
    () =>
      rewriteWikiLinks(textOnlyImages(text), pages, (id) => wikiPageHref(teamId, projectId, id)),
    [text, pages, teamId, projectId],
  )
  const onLinkClick = useCallback(
    (href: string, beside: boolean) => {
      const pageId = wikiPageOfHref(href, teamId, projectId)

      if (pageId) {
        onOpenPage(pageId)

        return true
      }
      if (/^https?:\/\//iu.test(href)) {
        void window.api?.appOpenExternal?.(href)

        return true
      }
      if (href.startsWith('/')) {
        if (onOpenNuphosLink?.(href, beside)) return true
        openInApp(href)

        return true
      }

      return false
    },
    [teamId, projectId, onOpenPage, onOpenNuphosLink],
  )

  return (
    <div className={clsx('wiki-md', className)}>
      <MessageResponse disableRawHtml bareDiagrams teamId={teamId} onLinkClick={onLinkClick}>
        {markdown}
      </MessageResponse>
    </div>
  )
}
