// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo, useReducer } from 'react'

import { useAccountLabelledInstances } from '../../../hooks/useAccountLabelledInstances'
import { useRuntimeInstances } from '../../../hooks/useRuntimeInstances'
import { useRuntimeQuotas } from '../../../hooks/useRuntimeQuotas'
import { useThisComputer } from '../../../hooks/useThisComputer'
import { newChatAgent } from '../../../lib/agentName'
import { actionableQuota } from '../../../lib/runtimeQuota'
import { creationRuntimes } from '../../../mexerica/engine/newBot'
import { useEngineEnabled } from '../../../mexerica/engine/useEngineEnabled'

import {
  chooseAgent,
  newChatChoiceKey,
  readNewChatChoice,
  saveNewChatChoice,
} from './newChatChoice'

import type { NewChatChoice } from './newChatChoice'
import type { SessionConfigPick } from '../../../api/session-config-types'

const NO_PICK: SessionConfigPick = {}

export function useNewConversationRuntime(teamId?: string, mode: 'chat' | 'bot' = 'chat') {
  // One saved choice for every new chat, pane and restart of this team.
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const catalog = useRuntimeInstances(teamId)
  const runtimeQuotas = useRuntimeQuotas(teamId)
  const owner = useThisComputer()
  // A computer that holds several accounts for one provider tells its agents apart by account.
  const labelled = useAccountLabelledInstances(catalog.instances)
  const choice = readNewChatChoice(newChatChoiceKey(teamId))
  const engineEnabled = useEngineEnabled()
  const { options: instances, candidates } = useMemo(
    () => creationRuntimes(labelled, owner, engineEnabled && mode === 'bot', choice?.runtimeId),
    [labelled, owner, mode, choice?.runtimeId, engineEnabled],
  )
  // The saved agent stands while it is usable; otherwise the nearest eligible one.
  // So an agent connected from the home composer is picked the moment it lists.
  const selected = newChatAgent(candidates, choice?.runtimeId, owner, (instance) => {
    const windows = actionableQuota(runtimeQuotas.get(instance.id))?.windows ?? []

    return windows.length ? Math.max(...windows.map((window) => window.usedPercent)) : undefined
  })
  const chosen = selected?.id === choice?.runtimeId ? selected : undefined

  function save(next: NewChatChoice) {
    saveNewChatChoice(newChatChoiceKey(teamId), next)
    rerender()
  }

  function selectConversationRuntime(runtimeId: string) {
    save(chooseAgent(choice, runtimeId))
  }

  const selectedRuntimeId = selected?.id

  function pickNewConversationSessionConfig(pick: SessionConfigPick) {
    if (selectedRuntimeId) save({ runtimeId: selectedRuntimeId, pick })
  }

  return {
    engineEnabled,
    botComputer: owner,
    newConversationRuntime: selected ?? null,
    newConversationSessionConfig: (chosen && choice?.pick) ?? NO_PICK,
    pickNewConversationSessionConfig,
    runtimeInstances: instances,
    runtimeInstancesLoading: catalog.loading && instances.length === 0,
    runtimeInstancesError: catalog.error,
    selectConversationRuntime,
    runtimeQuotas,
  }
}
