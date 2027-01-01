// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'
import { ChevronDown } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'

import { t } from '../../i18n'
import { Button } from '../ui/button'

import { SidebarSectionList } from './sections-list'

import type { SidebarArchive } from '../../mexerica/shell/useSidebarArchive'
import type { ComponentProps, RefObject } from 'react'

type ListProps = Omit<ComponentProps<typeof SidebarSectionList>, 'sections'>

type Props = {
  listProps: ListProps
  /** The edge of the pages the open list rises from, spanning their width. */
  row: RefObject<HTMLElement | null>
  archive: SidebarArchive
}

/** The archived list over the bottom of the pages, while a page's Archived button has it open. */
export function SidebarArchiveSection({ listProps, row, archive }: Props) {
  if (!archive.available) return null

  return <ArchivePopover listProps={listProps} row={row} state={archive} />
}

function ArchivePopover({
  listProps,
  row,
  state,
}: Omit<Props, 'archive'> & { state: SidebarArchive }) {
  const anchor = useRef<HTMLDivElement>(null)
  const observeHeight = useCallback((element: HTMLDivElement | null) => {
    const page = anchor.current?.closest<HTMLElement>('[data-mode-pages]')

    if (!element || !page) return
    const update = () =>
      page.style.setProperty(
        '--sidebar-archive-height',
        `${String(element.getBoundingClientRect().height)}px`,
      )
    const observer = new ResizeObserver(update)

    observer.observe(element)
    update()

    return () => observer.disconnect()
  }, [])
  const { open, setOpen, archive } = state
  const [panelVisible, setPanelVisible] = useState(false)

  if (open && !panelVisible) setPanelVisible(true)

  return (
    <div ref={anchor} data-archive-expanded={open || panelVisible ? 'true' : undefined}>
      <Popover.Root
        open={open}
        onOpenChange={setOpen}
        onOpenChangeComplete={(next) => {
          if (!next) setPanelVisible(false)
        }}
      >
        <Popover.Portal>
          <Popover.Positioner
            side="top"
            align="start"
            anchor={row}
            collisionPadding={0}
            className="z-floating"
          >
            <Popover.Popup
              ref={observeHeight}
              className="sidebar-archive-overlay flex max-h-[var(--available-height)] w-[var(--anchor-width)] flex-col px-2.5 outline-none"
            >
              <Popover.Close
                aria-expanded={open}
                className="flex h-7 w-full shrink-0 items-center gap-1.5 px-2 text-[13px] font-medium text-tertiary hover:text-secondary"
              >
                <Popover.Title render={<span />}>{t('Archived')}</Popover.Title>
                <ChevronDown className="size-3" />
              </Popover.Close>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-2 scrollbar-thin">
                <ArchiveItems
                  archive={archive}
                  listProps={{
                    ...listProps,
                    onSelect: (key) => {
                      setOpen(false)
                      listProps.onSelect(key)
                    },
                  }}
                />
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}

function ArchiveItems({
  listProps,
  archive,
}: {
  listProps: ListProps
  archive: SidebarArchive['archive']
}) {
  return (
    <>
      <SidebarSectionList
        {...listProps}
        sections={[
          {
            compact: true,
            // A reload keeps the rows it has until the new page arrives.
            loading: archive.loading && archive.items.length === 0,
            items: archive.items.map((chat) => ({
              key: `agent-session:${chat.sessionId}`,
              label: chat.title || chat.firstMessage || t('Untitled task'),
              enabled: true,
              task: true,
              readOnlyChat: true,
            })),
          },
        ]}
      />
      {archive.failed && (
        <Button variant="ghost" size="sm" onClick={archive.reload}>
          {t('Retry')}
        </Button>
      )}
      {archive.hasMore && (
        <Button
          variant="ghost"
          size="sm"
          disabled={archive.loadingMore}
          onClick={() => void archive.loadMore()}
        >
          {t('Load more')}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={() => listProps.onSelect('team.archived-chats')}>
        {t('View all')}
      </Button>
    </>
  )
}
