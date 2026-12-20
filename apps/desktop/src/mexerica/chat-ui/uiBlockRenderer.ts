import { createElement } from 'react'

import { DESKTOP_UI_CATALOG } from '../../../shared/mexerica/chat-ui-catalog.ts'

import { parseUiFence, resolveUiBlock } from './resolveUiBlock'
import { UiBlockCode, UiBlockLoading, UiBlockView } from './UiBlock'

import type { ComponentType } from 'react'

type FenceProps = { code: string; isIncomplete: boolean; language: string; meta?: string }

/**
 * The ```mexerica-ui fence renderer (MEP-1092). The chat's Markdown component is passed in, so a
 * block this app cannot draw shows its fallback the way the rest of the message is shown.
 */
export function createUiBlockRenderer(Markdown: ComponentType<{ children: string }>) {
  function UiBlockFence({ code, isIncomplete }: FenceProps) {
    if (isIncomplete) return createElement(UiBlockLoading)
    const resolved = resolveUiBlock(parseUiFence(code), DESKTOP_UI_CATALOG, { fromFence: true })

    if (resolved.kind === 'block')
      return createElement(UiBlockView, { block: resolved.block, Markdown })
    if (resolved.kind === 'fallback') return createElement(Markdown, null, resolved.markdown)

    return createElement(UiBlockCode, { code })
  }

  return { language: ['mexerica-ui'], component: UiBlockFence }
}
