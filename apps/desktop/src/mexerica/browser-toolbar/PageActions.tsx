import { BrowserExtensions } from '../../views/browser/BrowserExtensions'
import { BrowserAudioButton } from '../browser-audio/BrowserAudioButton'
import { ExternalPageButton } from '../browser-profiles/HistoryButtons'
import { PageMarkButtons } from '../page-drawing/PageMarkButtons'

import { OverflowItems } from './OverflowItems'

import type { usePageComments } from '../prototypes/usePageComments'
import type { WebviewTag } from 'electron'
import type { RefObject } from 'react'

/** The toolbar's buttons after the profile. A narrow one keeps Draw and a menu with the rest. */
export function PageActions({
  narrow,
  reload,
  tabId,
  guestId,
  url,
  active,
  ready,
  canGoForward,
  marks,
  buttonClass,
  viewRef,
}: {
  narrow: boolean
  reload?: { loading: boolean }
  tabId: string
  guestId: number | null
  url: string
  active: boolean
  ready: boolean
  canGoForward: boolean
  /** Absent where the page cannot be commented on or drawn over. */
  marks?: { comments: ReturnType<typeof usePageComments>; disabled: boolean }
  buttonClass: string
  viewRef: RefObject<WebviewTag | null>
}) {
  return (
    <>
      <BrowserExtensions
        tabId={guestId}
        url={url}
        active={active}
        buttonClass={buttonClass}
        viewRef={viewRef}
        more={
          narrow && (
            <OverflowItems
              tabId={tabId}
              viewRef={viewRef}
              ready={ready}
              canGoForward={canGoForward}
              reload={reload}
              comment={
                marks && {
                  disabled: marks.disabled || marks.comments.drawing,
                  toggle: marks.comments.toggle,
                }
              }
            />
          )
        }
      />
      {marks && <PageMarkButtons {...marks} buttonClass={buttonClass} compact={narrow} />}
      {!narrow && (
        <>
          <BrowserAudioButton tabId={tabId} />
          <ExternalPageButton viewRef={viewRef} ready={ready} buttonClass={buttonClass} />
        </>
      )}
    </>
  )
}
