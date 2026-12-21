// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { composerOf } from '../../components/agent/panel/modelSelectorParts.ts'
import { isMac } from '../../lib/platform.ts'
import { MOD_ENTER, hasPrimaryModifier } from '../composer-send/mode.ts'

import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

/** Send immediately into a running turn (bypass queue-first). */
export const SEND_NOW_COMBO = MOD_ENTER

/**
 * Send the message and jump to the next conversation needing attention.
 *
 * Uses `mod+alt+enter` instead of `mod+shift+enter` because `mod+shift+enter`
 * is globally intercepted in Electron (`apps/desktop/electron/main/windows.ts`,
 * line 303, `toggle-dock-expanded`) before the renderer ever sees it.
 * `mod+alt+enter` has no conflict with:
 * - `windows.ts` (line 265 bails out when `input.alt` is true),
 * - `decisionKeys.ts` (with `altKey` it only matches `Digit1`–`Digit9`),
 * - `chat-nav.ts` (only uses `alt+ArrowUp` / `alt+ArrowDown`).
 */
export const SEND_AND_NEXT_COMBO = 'mod+alt+enter'

/** Live decision cards mark their root with this selector while awaiting input. */
const LIVE_DECISION_CARD = '[data-decision-card]'

export type QuickSendAction = 'sendNow' | 'sendAndNext'

export type QuickSendEventLike = {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  isComposing?: boolean
  keyCode?: number
  defaultPrevented?: boolean
}

export type QuickSendOptions = {
  mac?: boolean
  composing?: boolean
  readOnly?: boolean
  sendBlocked?: boolean
  sendDisabled?: boolean
  hasPayload?: boolean
  canSendNow?: boolean
  hasNextPending?: boolean
  hasDecisionCard?: boolean
  allowSendNowShortcut?: boolean
}

/**
 * Returns true when a visible live decision card would own `mod+enter` for
 * approval in the same composer scope (mirroring `ownsShortcut` in
 * `modelSelectorParts.ts`). Cards in hidden tabs or other split panes do not
 * block this composer.
 */
export function hasOpenDecisionCard(from?: Element | null): boolean {
  if (typeof document === 'undefined') return false
  const visibleCards = [...document.querySelectorAll<HTMLElement>(LIVE_DECISION_CARD)].filter(
    (card) => (typeof card.checkVisibility === 'function' ? card.checkVisibility() : true),
  )

  if (visibleCards.length === 0) return false
  if (!from) return true

  return visibleCards.some((card) => {
    const scope = composerOf(card)

    return scope ? scope.contains(from) : false
  })
}

/**
 * Resolves a composer keydown event to a quick-send action, or `null` if any
 * guard blocks it (decision card on `mod+enter`, IME, empty, disabled, idle
 * steer, wrong combo).
 */
export function resolveQuickSendShortcut(
  event: QuickSendEventLike,
  opts: QuickSendOptions,
): QuickSendAction | null {
  if (event.defaultPrevented) return null
  if (opts.composing || event.isComposing || event.keyCode === 229) return null
  if (opts.readOnly || opts.sendBlocked || opts.sendDisabled || !opts.hasPayload) return null
  if (event.key !== 'Enter' || event.shiftKey) return null

  const mac = opts.mac ?? isMac
  const mod = hasPrimaryModifier(event, mac)

  if (!mod) return null

  // With Alt held, decisionKeys.ts only matches Digit1–9, so mod+alt+enter
  // never conflicts with an open decision card.
  if (event.altKey) return 'sendAndNext'

  if (opts.hasDecisionCard) return null

  return opts.canSendNow && opts.allowSendNowShortcut !== false ? 'sendNow' : null
}

/**
 * Keydown bridge for `useComposerActions` so quick-send guard logic stays
 * isolated outside the upstream composer hook.
 */
export function handleQuickSendKeyDown(
  event: ReactKeyboardEvent<HTMLDivElement>,
  opts: Omit<QuickSendOptions, 'hasDecisionCard'> & {
    onSendNow?: () => void
    onSendAndNext?: () => void
  },
): boolean {
  const native = event.nativeEvent as globalThis.KeyboardEvent & { keyCode?: number }
  const mac = opts.mac ?? isMac
  const hasDecisionCard =
    opts.allowSendNowShortcut !== false && hasOpenDecisionCard(event.currentTarget)
  const mod = hasPrimaryModifier(event, mac)

  // Never let mod+enter fall through to plain Enter send while a decision card
  // is open in this composer's scope (even if the card's own handler declined).
  if (
    hasDecisionCard &&
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.altKey &&
    mod &&
    !opts.composing &&
    !native.isComposing &&
    native.keyCode !== 229
  ) {
    event.preventDefault()

    return true
  }

  const action = resolveQuickSendShortcut(
    {
      key: event.key,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      isComposing: native.isComposing,
      keyCode: native.keyCode,
      defaultPrevented: event.defaultPrevented,
    },
    {
      ...opts,
      mac,
      hasDecisionCard,
    },
  )

  if (!action) return false
  event.preventDefault()
  if (action === 'sendNow') {
    if (!opts.onSendNow) return false
    opts.onSendNow()

    return true
  }
  if (!opts.onSendAndNext) return false
  opts.onSendAndNext()

  return true
}
