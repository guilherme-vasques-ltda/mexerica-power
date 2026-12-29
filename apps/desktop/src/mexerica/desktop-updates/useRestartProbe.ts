import { useEffect } from 'react'

import { RESTART_IDLE_PROBE } from '../../../shared/mexerica/restart-activity'
import { composerDraftPending } from '../../components/agent/panel/composerDrafts'
import { getRuntimeStates } from '../../lib/agentRuntimeStates'
import { supportDraftPending } from '../support-chat/draft'

import { rendererHasRestartActivity } from './restartActivity'

const editable =
  'textarea, [contenteditable="true"], input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="password"], input[type="url"], input[type="tel"]'

// A toast is a dialog too, not modal: an error left on screen is not someone at work.
const dialogs =
  'dialog[open], [role="alertdialog"]:not([aria-modal="false"]), [role="dialog"]:not([aria-modal="false"]), [aria-modal="true"]'

/** Answers the main process before a restart nobody asked for. Only a page that answers with
 * nothing being written, recorded, running or waiting lets it go on. */
export function useRestartProbe(active: boolean) {
  useEffect(() => {
    if (!active) return
    const edited = new Set<Element>()
    const input = (event: Event) => {
      if (!(event.target instanceof Element)) return
      const editor = event.target.closest(editable)

      if (editor) edited.add(editor)
    }
    const idle = (event: Event) => {
      for (const field of edited) if (!field.isConnected) edited.delete(field)
      const unsent = [...edited].some((field) =>
        field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
          ? field.value.trim() !== ''
          : Boolean(field.textContent?.trim()),
      )
      const work = [...getRuntimeStates().values()].some(
        (state) =>
          state.state === 'active' ||
          state.requestPending ||
          state.requests?.length ||
          state.automation?.running ||
          state.automation?.pending.length ||
          state.tools?.some((tool) => tool.terminal?.status === 'running'),
      )

      if (
        !unsent &&
        !work &&
        !composerDraftPending() &&
        !supportDraftPending() &&
        !rendererHasRestartActivity() &&
        !document.querySelector(dialogs)
      )
        event.preventDefault()
    }

    window.addEventListener('input', input, true)
    window.addEventListener(RESTART_IDLE_PROBE, idle)

    return () => {
      window.removeEventListener('input', input, true)
      window.removeEventListener(RESTART_IDLE_PROBE, idle)
    }
  }, [active])
}
