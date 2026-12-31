// Mexerica (MEP-2769): the Agent's details ask in a dialog what the message box asks above itself.
import { FolderInput } from 'lucide-react'
import { createElement } from 'react'

import { t } from '../../i18n/index.ts'

import { DestinationServicesList } from './DestinationServicesList'
import { cancelMove, confirmMove } from './moveFlow'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { MoveState } from './moveStore'

function confirmLabel(carryFiles: boolean, withoutFiles: boolean): string {
  if (carryFiles) return t('Move with files')
  if (withoutFiles) return t('Move without files')

  return t('Move')
}

/** The dialog also closes itself after a confirmation, which a changed list outlives. */
const keptOpen = new Set<string>()
/** The conversation the details are on: an answer read for another one moves nothing. */
let shown = ''

export function showingDetails(key: string) {
  shown = key
}

export function detailsConfirm(
  key: string,
  state: MoveState | undefined,
): RuntimeControl['confirm'] {
  if (state?.step !== 'asking' || state.request.surface !== 'details') return undefined
  const { request, plan, lines, services } = state

  return {
    title: t('Move to {name}?', { name: request.to.name }),
    description: lines.join(' '),
    ...(services
      ? {
          details: createElement(DestinationServicesList, {
            target: request.to.name,
            services,
            changed: state.changed,
          }),
        }
      : {}),
    sharedComputerDocs: state.docs,
    confirmLabel: confirmLabel(plan.carryFiles, state.withoutFiles),
    ...(plan.carryFiles
      ? { icon: createElement(FolderInput, { className: 'h-4 w-4', strokeWidth: 2 }) }
      : {}),
    onConfirm: () => {
      if (services) keptOpen.add(key)

      return confirmMove(key, () => shown === key)
    },
    onCancel: () => {
      if (!keptOpen.delete(key)) cancelMove(key)
    },
  }
}
