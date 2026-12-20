// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'

import { t } from '../i18n'

import { AppAlertDialog } from './ui/alert-dialog'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
} from './ui/menu'

import type { ComponentType, ReactNode } from 'react'

type ContextMenuIcon = ComponentType<{ className?: string; strokeWidth?: number | string }>

export type ContextMenuAction = {
  key: string
  label: string
  icon?: ContextMenuIcon
  // Optional confirmation prompt — if set, ask before running.
  confirm?: string
  /** The confirm button, when the action's own name would read badly there (next to Cancel). */
  confirmLabel?: string
  destructive?: boolean
  disabled?: boolean
  // Optional sublabel rendered grey on the right (e.g. "soon", a <Kbd> shortcut).
  hint?: ReactNode
  /** Nested actions opened beside this item, e.g. the snooze presets. */
  submenu?: ContextMenuItem[]
  onSelect: () => void | Promise<void>
}

export type ContextMenuSeparator = { key: string; separator: true }

// A non-interactive section heading that labels the group of items below it
// (e.g. "Cloud", "Document"). Rendered as an uppercase group label.
export type ContextMenuHeader = { key: string; header: true; label: string }

export type ContextMenuItem = ContextMenuAction | ContextMenuSeparator | ContextMenuHeader

type Props = {
  x: number
  y: number
  items: ContextMenuItem[]
  onClose: () => void
  /** Stacking class for the menu, when it opens above something that sits over the usual layer (e.g. `z-lightbox`). */
  positionerClassName?: string
}

/**
 * Cursor-anchored action menu. Public API ({ x, y, items, onClose }) is
 * unchanged so all call sites keep working; internally it now composes the
 * shared Base UI `Menu` with a virtual anchor at the cursor, which gives us
 * collision-aware positioning, outside-click / Escape dismissal, and keyboard
 * navigation for free.
 */
export function ContextMenu({ x, y, items, onClose: dismiss, positionerClassName }: Props) {
  const [confirmAction, setConfirmAction] = useState<ContextMenuAction | null>(null)
  // The menu takes focus while open; closing hands it back, e.g. to the row ⇧F10 opened it from.
  const [returnFocus] = useState(() => document.activeElement)
  const onClose = () => {
    if (returnFocus instanceof HTMLElement && returnFocus !== document.body) returnFocus.focus()
    dismiss()
  }

  // A zero-size virtual element pinned at the cursor for Base UI to anchor to.
  const anchor = useMemo(
    () => ({
      getBoundingClientRect: () => ({
        x,
        y,
        top: y,
        left: x,
        right: x,
        bottom: y,
        width: 0,
        height: 0,
        toJSON() {},
      }),
    }),
    [x, y],
  )

  function pick(action: ContextMenuAction) {
    if (action.disabled) return
    if (action.confirm) {
      // Keep this component mounted and swap to the confirm dialog.
      setConfirmAction(action)

      return
    }
    void action.onSelect()
    // Base UI closes the menu (closeOnClick) → onOpenChange → onClose.
  }

  function renderItem(item: ContextMenuItem): ReactNode {
    if ('separator' in item) {
      return <MenuSeparator key={item.key} />
    }
    if ('header' in item) {
      // A plain, non-interactive label. Base UI's MenuGroupLabel needs a
      // <Menu.Group> parent context we don't set up in this flat list, so
      // render the same styling directly instead.
      return (
        <div
          key={item.key}
          className="px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-tertiary select-none"
        >
          {item.label}
        </div>
      )
    }
    const Icon = item.icon
    const icon = Icon ? <Icon className="h-3.5 w-3.5" strokeWidth={1.8} /> : undefined

    if (item.submenu) {
      return (
        <MenuSubmenu key={item.key}>
          <MenuSubmenuTrigger
            icon={icon}
            disabled={item.disabled}
            chevron={<ChevronRight className="h-3 w-3" />}
          >
            {item.label}
          </MenuSubmenuTrigger>
          <MenuContent align="start" className="w-max min-w-[180px]">
            {item.submenu.map(renderItem)}
          </MenuContent>
        </MenuSubmenu>
      )
    }

    return (
      <MenuItem
        key={item.key}
        icon={icon}
        hint={item.hint}
        destructive={item.destructive}
        disabled={item.disabled}
        closeOnClick={!item.confirm}
        onClick={() => pick(item)}
      >
        {item.label}
      </MenuItem>
    )
  }

  if (confirmAction) {
    return (
      <AppAlertDialog
        open
        title={confirmAction.label}
        description={confirmAction.confirm ?? ''}
        // The action's own name ("Remove from team", "Cancel invite"), not a generic Delete.
        confirmLabel={
          confirmAction.confirmLabel ??
          (confirmAction.destructive ? confirmAction.label : t('Confirm'))
        }
        destructive={confirmAction.destructive}
        onConfirm={confirmAction.onSelect}
        onClose={onClose}
      />
    )
  }

  return (
    <Menu
      open
      onOpenChange={(open, details) => {
        if (open) return
        // `open` is pinned true, so this menu only disappears when the parent
        // unmounts it via onClose. Close ONLY on an explicit dismissal —
        // picking an item, Escape, or a click/press outside. Every other
        // reason (focus-out when the pointer leaves the popup, etc.) is ignored
        // so the menu doesn't vanish the moment the cursor moves off it.
        const reason = details.reason

        if (
          reason === 'item-press' ||
          reason === 'close-press' ||
          reason === 'escape-key' ||
          reason === 'outside-press'
        ) {
          onClose()
        }
      }}
    >
      <MenuContent
        anchor={anchor}
        side="bottom"
        align="start"
        sideOffset={4}
        positionerClassName={positionerClassName}
        // `!bg-elevated` overrides MenuContent's default `bg-main` so the
        // right-click menu sits on the lighter elevated surface.
        className="titlebar-no-drag min-w-[200px] py-1 text-[12.5px] !bg-elevated"
      >
        {items.map(renderItem)}
      </MenuContent>
    </Menu>
  )
}
