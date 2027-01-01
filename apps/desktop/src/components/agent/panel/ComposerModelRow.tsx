import { ComposerContext } from '../../../mexerica/chat/ChatContextStatus'
import { withEngine } from '../../../mexerica/chat/chatEngine'

import { ModelSelector } from './ModelSelector'

import type { ComposerProps } from './useComposer'
import type { ModelControl } from './ModelSelector'
import type { ReactNode, RefObject } from 'react'

/** The line under the message box: the AI picker and the conversation space used. */
export function ComposerModelRow({
  picker,
  runtimeControl,
  modelSession,
  modelLocked,
  runtimeState,
  readOnly,
  openRuntimes,
  menuAnchor,
  children,
}: Pick<ComposerProps, 'runtimeControl' | 'modelSession' | 'modelLocked' | 'runtimeState'> & {
  picker?: ModelControl
  readOnly: boolean
  openRuntimes: (open: boolean) => void
  menuAnchor?: RefObject<HTMLElement | null>
  /** Controls of the box that this chat keeps out of it. */
  children?: ReactNode
}) {
  return (
    <div className="@container mt-1 flex min-w-0 flex-wrap items-center gap-1 text-xs text-secondary empty:hidden">
      {picker && (
        <ModelSelector
          control={withEngine(picker, runtimeControl, openRuntimes)}
          provider={runtimeControl?.value?.provider}
          disabled={readOnly || Boolean(modelLocked)}
          disabledHint={modelLocked}
          chipAnchor={menuAnchor}
          inComposer
        />
      )}
      {children}
      {picker && !readOnly && (
        <ComposerContext
          sessionId={modelSession?.sessionId}
          runtimeState={modelSession ? runtimeState : undefined}
          modelControl={picker}
          menuAnchor={menuAnchor}
        />
      )}
    </div>
  )
}
