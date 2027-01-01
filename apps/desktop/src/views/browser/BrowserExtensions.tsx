// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import {
  ChevronRight,
  Ellipsis,
  Pin,
  PinOff,
  Power,
  Puzzle,
  RotateCw,
  Store,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { Menu, MenuContent, MenuItem, MenuSubmenu, MenuTrigger } from '../../components/ui/menu'
import { MenuSeparator, MenuSubmenuTrigger } from '../../components/ui/menu-extras'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { runExtension } from './runExtension'
import { WEB_STORE_URL, addableExtensionId } from './webStore'

import type { BrowserExtensionItem } from '../../api/browser-extension-types'
import type { WebviewTag } from 'electron'
import type { ReactNode, RefObject } from 'react'

function ExtensionIcon({ item, className }: { item: BrowserExtensionItem; className?: string }) {
  return item.icon ? (
    <img src={item.icon} alt="" className={clsx('object-contain', className)} draggable={false} />
  ) : (
    <Puzzle className={className} aria-hidden="true" />
  )
}

/**
 * The browser toolbar's extensions: an "Add to Nuphos" button on a Web Store
 * item page, pinned buttons that open each popup, and a menu whose rows open any extension,
 * as in Chrome, with Pin and Remove in each row's submenu (hover or arrow key). Shows nothing
 * for a tab outside the user's browser session (an agent's), which has no extensions.
 *
 * With `more`, the narrow toolbar's other actions, the menu is always there and also holds
 * what would take more room: the Web Store button and the pinned ones.
 */
export function BrowserExtensions({
  tabId,
  url,
  active,
  buttonClass,
  viewRef,
  more,
}: {
  /** The Dock tab's web contents ID; null until its page attaches. */
  tabId: number | null
  url: string
  active: boolean
  buttonClass: string
  viewRef: RefObject<WebviewTag | null>
  more?: ReactNode
}) {
  const [result, setResult] = useState<{
    tabId: number
    items: BrowserExtensionItem[] | null
    failed?: boolean
  }>()
  const request = useRef(0)
  const items = result && tabId !== null && result.tabId === tabId ? result.items : null
  const [adding, setAdding] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)

  const refresh = useCallback(() => {
    if (tabId === null) return
    const read = ++request.current

    void api
      .browserExtensions(tabId)
      .then((items) => {
        if (read === request.current) setResult({ tabId, items })
      })
      .catch((error: unknown) => {
        if (read !== request.current) return
        setResult({ tabId, items: null, failed: true })
        toast.apiError(t('Something went wrong'), error)
      })
  }, [tabId])

  useEffect(() => {
    refresh()

    return api.onBrowserExtensionsChanged(refresh)
  }, [refresh])

  // Extensions act on the tab the user is looking at.
  useEffect(() => {
    if (active && tabId !== null && items) void api.browserExtensionSelectTab(tabId)
  }, [active, items, tabId])

  if (result?.failed && result.tabId === tabId && !more)
    return (
      <button
        type="button"
        className={buttonClass}
        onClick={refresh}
        aria-label={t('Try again')}
        title={t('Extensions')}
      >
        <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    )
  if (!more && (tabId === null || !items)) return null
  const listed = tabId === null ? null : items
  // The store's own "Add to Chrome" can't work here, so offer ours beside the address.
  const addableId = listed && addableExtensionId(url, listed)

  const add = (id: string) => {
    setAdding(true)
    api
      .browserExtensionAdd(id, tabId!)
      .catch((error: unknown) => toast.apiError(t('Could not add the extension'), error))
      .finally(() => setAdding(false))
  }
  const run = (item: BrowserExtensionItem, anchor: Element) =>
    runExtension(api.browserExtensionActivate, item, tabId!, anchor)
  const change = (operation: Promise<void>) => {
    operation.catch((error: unknown) => toast.apiError(t('Could not change this setting'), error))
  }
  const remove = (id: string) => {
    api
      .browserExtensionRemove(id, tabId!)
      .catch((error: unknown) => toast.apiError(t('Could not remove the extension'), error))
  }

  return (
    <>
      {addableId && !more && (
        <Button
          size="sm"
          className="ms-1 !h-7 shrink-0 gap-1.5 px-2 text-[12.5px]"
          disabled={adding}
          onClick={() => add(addableId)}
        >
          <Puzzle className="h-3.5 w-3.5" aria-hidden="true" />
          {adding ? t('Adding…') : t('Add to Nuphos')}
        </Button>
      )}
      {(more ? [] : (listed ?? []))
        .filter((item) => item.pinned && !item.error && !item.disabled)
        .map((item) => (
          <Tooltip key={item.id} content={item.name} side="bottom">
            <button
              type="button"
              className={clsx(buttonClass, 'relative')}
              aria-label={item.name}
              onClick={(event) => run(item, event.currentTarget)}
            >
              <ExtensionIcon item={item} className="h-4 w-4" />
              {item.badge && (
                <span
                  className="absolute -end-0.5 -top-0.5 min-w-3 rounded-sm px-0.5 text-[8px] font-semibold leading-3 text-white"
                  style={{ backgroundColor: item.badge.color ?? '#5f6368' }}
                >
                  {item.badge.text.slice(0, 4)}
                </span>
              )}
            </button>
          </Tooltip>
        ))}
      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuTrigger
          render={
            <button
              ref={menuButton}
              type="button"
              className={buttonClass}
              title={more ? t('More actions') : t('Extensions')}
              aria-label={more ? t('More actions') : t('Extensions')}
            >
              {more ? (
                <Ellipsis className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Puzzle className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          }
        />
        <MenuContent align="end" className="w-[260px]">
          {more}
          {more && listed && <MenuSeparator />}
          {addableId && more && (
            <MenuItem
              icon={<Puzzle className="h-3.5 w-3.5" />}
              disabled={adding}
              onClick={() => add(addableId)}
            >
              {t('Add to Nuphos')}
            </MenuItem>
          )}
          {listed && (
            <MenuItem
              icon={<Store className="h-3.5 w-3.5" />}
              onClick={() => {
                if (viewRef.current) viewRef.current.src = WEB_STORE_URL
              }}
            >
              {t('Find extensions in the Chrome Web Store')}
            </MenuItem>
          )}
          {listed && listed.length > 0 && <MenuSeparator />}
          {listed?.map((item) => (
            <MenuSubmenu key={item.id}>
              <MenuSubmenuTrigger
                icon={<ExtensionIcon item={item} className="h-4 w-4" />}
                chevron={<ChevronRight className="h-3 w-3" />}
                title={item.error ?? undefined}
                onClick={(event) => {
                  if (!run(item, menuButton.current ?? event.currentTarget)) return
                  event.preventDefault()
                  setMenuOpen(false)
                }}
              >
                {item.disabled || item.error
                  ? t('{name} (turned off)', { name: item.name })
                  : item.name}
              </MenuSubmenuTrigger>
              <MenuContent align="start" className="w-[240px]">
                <div className="space-y-1 px-2.5 py-1.5 text-xs text-secondary">
                  {item.version && (
                    <p>
                      {t('Version')} <bdi>{item.version}</bdi> · Chrome Web Store
                    </p>
                  )}
                  {item.sites && item.sites.length > 0 && (
                    <p className="max-h-24 overflow-auto break-all">
                      {t('Access')} · <bdi>{item.sites.join(', ')}</bdi>
                    </p>
                  )}
                </div>
                <MenuItem
                  icon={<Power className="h-3.5 w-3.5" />}
                  onClick={() =>
                    change(api.browserExtensionEnabled(item.id, !!item.disabled, tabId!))
                  }
                >
                  {item.error ? t('Retry') : item.disabled ? t('Turn on') : t('Turn off')}
                </MenuItem>
                {!item.error && !item.disabled && (
                  <MenuItem
                    icon={
                      item.pinned ? (
                        <PinOff className="h-3.5 w-3.5" />
                      ) : (
                        <Pin className="h-3.5 w-3.5" />
                      )
                    }
                    onClick={() => change(api.browserExtensionPin(item.id, !item.pinned, tabId!))}
                  >
                    {item.pinned ? t('Unpin from toolbar') : t('Pin to toolbar')}
                  </MenuItem>
                )}
                <MenuItem
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  destructive
                  onClick={() => remove(item.id)}
                >
                  {t('Remove from Nuphos…')}
                </MenuItem>
              </MenuContent>
            </MenuSubmenu>
          ))}
        </MenuContent>
      </Menu>
    </>
  )
}
