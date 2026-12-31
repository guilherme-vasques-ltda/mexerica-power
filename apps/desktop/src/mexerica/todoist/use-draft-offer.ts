import { t } from '../../i18n'

import { todoistDraftAction } from './access'
import { useTodoist } from './use-todoist'

import type { TodoistDraftDestination } from './draft-destination'

export type TodoistDraftOffer = {
  kind: 'todoist'
  action: NonNullable<ReturnType<typeof todoistDraftAction>>
  accountKey?: string
}

export function draftActionLabel(action: TodoistDraftOffer['action']) {
  if (action === 'connect') return t('Connect')
  if (action === 'reconnect') return t('Sign in again')

  return t('Configure access')
}

export function useTodoistDraftOffer(
  scope: TodoistDraftDestination | undefined,
  query: string | null,
) {
  const state = useTodoist(scope?.teamId ?? '')

  // Require a deliberate prefix. A bare @ and queries for people never open a connector.
  if (!scope || state.isError || query === null || !/^tod(?:o(?:i(?:s(?:t)?)?)?)?$/iu.test(query))
    return null
  const action = todoistDraftAction(state.data, scope.botId)

  return action
    ? ({ kind: 'todoist', action, accountKey: state.data?.bots?.accountKey } as const)
    : null
}
