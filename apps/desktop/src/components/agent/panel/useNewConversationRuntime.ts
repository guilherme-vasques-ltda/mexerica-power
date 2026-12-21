// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useMemo, useReducer } from 'react'

import { useAccountLabelledInstances } from '../../../hooks/useAccountLabelledInstances'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useLocalRuntimeState } from '../../../hooks/useLocalRuntimeState'
import { useRuntimeInstances } from '../../../hooks/useRuntimeInstances'
import { useRuntimeQuotas } from '../../../hooks/useRuntimeQuotas'
import { useThisComputer } from '../../../hooks/useThisComputer'
import { newChatAgent } from '../../../lib/agentName'
import { queryClient } from '../../../lib/query/client'
import { useLegacyAiLinks } from '../../../mexerica/connect-ai/state'
import { teamDefaultModelQuery } from '../../../mexerica/connect-ai/teamDefaultModelQuery'
import { pickedOfflineAgent } from '../../../mexerica/computer-wait/sendFields'
import { botConnectionOptions } from '../../../mexerica/engine/legacyChoices'
import {
  creationRuntimes,
  preferredBotRuntimes,
  teamDefaultBotRuntime,
} from '../../../mexerica/engine/newBot'
import { useEngineCapability } from '../../../mexerica/engine/useEngineEnabled'
import { useEngineOffer } from '../../../mexerica/engine/useEngineOffer'
import { useQueueCapabilities } from '../../../mexerica/queue/state'

import {
  chooseAgent,
  newChatChoiceKey,
  readNewChatChoice,
  saveNewChatChoice,
} from './newChatChoice'

import type { SessionConfigPick } from '../../../api/session-config-types'
import type { NewChatChoice } from './newChatChoice'

const NO_PICK: SessionConfigPick = {}

export function useNewConversationRuntime(teamId?: string, mode: 'chat' | 'bot' = 'chat') {
  // One saved choice for every new chat, pane and restart of this team.
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const catalog = useRuntimeInstances(teamId)
  const runtimeQuotas = useRuntimeQuotas(teamId)
  const owner = useThisComputer()
  // A computer that holds several accounts for one provider tells its agents apart by account.
  const labelled = useAccountLabelledInstances(catalog.instances)
  const choice = readNewChatChoice(newChatChoiceKey(teamId, mode))
  const userId = useCurrentUser()?.id
  const readTeamDefault = mode === 'bot' && Boolean(teamId && userId) && !choice
  const teamDefault = useQuery(
    { ...teamDefaultModelQuery(teamId ?? '', userId), enabled: readTeamDefault },
    queryClient,
  )
  const { available: engineEnabled, checking: engineChecking } = useEngineCapability()
  const offer = useEngineOffer()
  const { data: links } = useLegacyAiLinks(mode === 'bot')
  const openCodeInstalled = useLocalRuntimeState()?.agents.opencode?.cli?.installed === true
  const selectedChoice = useMemo(
    () =>
      mode === 'bot'
        ? botConnectionOptions(
            labelled,
            owner,
            links,
            openCodeInstalled,
            offer.data,
            choice?.runtimeId,
          )
        : { rows: labelled, saved: choice?.runtimeId },
    [mode, labelled, owner, links, openCodeInstalled, offer.data, choice?.runtimeId],
  )
  const { options: instances, candidates: available } = useMemo(
    () =>
      creationRuntimes(
        selectedChoice.rows,
        owner,
        engineEnabled && mode === 'bot',
        selectedChoice.saved,
        'primary' in selectedChoice ? selectedChoice.primary : undefined,
      ),
    [selectedChoice, owner, engineEnabled, mode],
  )
  const candidates =
    'waitingForLegacy' in selectedChoice && selectedChoice.waitingForLegacy ? [] : available
  const preferred =
    mode === 'bot' && engineEnabled
      ? preferredBotRuntimes(candidates, selectedChoice.saved, owner)
      : candidates
  const { computerWait } = useQueueCapabilities()
  const teamRuntimeId =
    readTeamDefault && !teamDefault.isError && teamDefault.data?.supported
      ? teamDefault.data.value?.runtimeId
      : undefined
  const teamRuntime = teamDefaultBotRuntime(
    candidates,
    teamRuntimeId,
    'primary' in selectedChoice ? selectedChoice.primary : undefined,
  )
  const waitingForTeamDefault =
    readTeamDefault &&
    (teamDefault.isPending ||
      (teamRuntimeId?.includes('_mexerica-engine_') && (engineChecking || offer.isLoading)))
  // The saved agent stands while it is usable; otherwise the nearest eligible one.
  // So an agent connected from the home composer is picked the moment it lists.
  // Mexerica (MEP-796): one whose computer is only offline stands too, when sends can wait for it.
  const selected =
    pickedOfflineAgent(candidates, selectedChoice.saved, computerWait) ??
    teamRuntime ??
    newChatAgent(preferred, selectedChoice.saved, owner, (instance) => {
      const windows = runtimeQuotas.get(instance.id)?.windows ?? []

      return windows.length ? Math.max(...windows.map((window) => window.usedPercent)) : undefined
    })
  const chosen = selected?.id === choice?.runtimeId ? selected : undefined

  function save(next: NewChatChoice) {
    saveNewChatChoice(newChatChoiceKey(teamId, mode), next)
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
    runtimeInstancesLoading:
      (catalog.loading && instances.length === 0) || waitingForTeamDefault === true,
    runtimeInstancesError: catalog.error,
    selectConversationRuntime,
    runtimeQuotas,
  }
}
