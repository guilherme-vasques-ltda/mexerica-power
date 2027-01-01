// A Bot's topic that has not started (MEP-1539) takes another connection and model from the chat's
// own picker, where the server offers it. The server decides whether it started: what is here only
// says whether the picker is worth offering.
import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { atlasError, parseAtlasError } from '../../api/errors'
import { waitingMessages } from '../../components/agent/panel/queuedAutoSend'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { heldEnginePick } from '../chat/pendingEnginePick'

import { useBotTopics } from './topics'

import type { Tab } from '../../components/agent/panel/model'

export type TopicRepick = {
  /** The built-in AI's connection proven for this Bot, offered beside the others. */
  nativeRuntimeId?: string
  setModel: (modelId: string) => Promise<void>
  moveTo: (runtimeId: string) => Promise<void>
}

export type RepickTab = Pick<
  Tab,
  | 'sessionId'
  | 'runtimeId'
  | 'botTopicOf'
  | 'messages'
  | 'queued'
  | 'streaming'
  | 'readOnly'
  | 'foreign'
  | 'runtimeState'
>

/** The server's refusals in the person's language. */
function refusalText(error: unknown): string | undefined {
  switch (parseAtlasError(error).code) {
    case 'topic_started':
      return t('This topic keeps the model it was started with.')
    case 'model_unavailable':
      return t('That model can no longer be used here. Choose another.')
    case undefined:
    default:
      return
  }
}

type Moved = { runtimeId: string; runtimeLabel: string; agentRuntime: Tab['agentRuntime'] }

/**
 * Nothing was said in it. A send the server refused stays on screen without having been stored, so
 * the conversation is read rather than judged by what this window shows.
 */
function useUntouched(teamId: string, tab: RepickTab | null, offered: boolean): boolean {
  const idle = offered && tab !== null && !tab.streaming && waitingMessages(tab).length === 0
  const shown = tab?.messages.length ?? 0
  const sessionId = tab?.sessionId ?? ''
  const stored = useQuery(
    {
      queryKey: ['team', teamId, 'mexerica-topic-untouched', sessionId, shown] as const,
      queryFn: async () =>
        (await api.agentGetConversation(sessionId, teamId, { tail: 1 })).messages.length === 0,
      enabled: idle && shown > 0,
      staleTime: 0,
      retry: false,
    },
    queryClient,
  )

  return idle && (shown === 0 || stored.data === true)
}

export function useTopicRepick(
  teamId: string | undefined,
  tab: RepickTab | null,
  update: (patch: Moved) => void,
): TopicRepick | undefined {
  const bot = teamId ? tab?.botTopicOf : undefined
  const { capabilities, nativeRuntimeId } = useBotTopics(teamId ?? '', bot)
  const sessionId = tab?.sessionId
  const offered = Boolean(
    bot && sessionId && !tab?.foreign && !tab?.readOnly && capabilities.includes('repick_model'),
  )
  const untouched = useUntouched(teamId ?? '', tab, offered)

  // A topic whose model is gone may change it too, whatever was said in it.
  const open = untouched || (offered && tab?.runtimeState?.modelOff)

  if (!open || !teamId || !bot || !sessionId) return
  const runtimeNow = tab?.runtimeId

  const pick = async (runtimeId: string, modelId: string) => {
    const moved = (await window.api.mexericaSetBotTopicModel(teamId, bot, sessionId, {
      runtimeId,
      modelId,
    })) as Moved

    update({
      runtimeId: moved.runtimeId,
      runtimeLabel: moved.runtimeLabel,
      agentRuntime: moved.agentRuntime,
    })
  }

  return {
    nativeRuntimeId,
    setModel: async (modelId) => {
      if (!runtimeNow) return

      try {
        await pick(runtimeNow, modelId)
      } catch (error) {
        const message = refusalText(error)

        throw message ? atlasError({ ...parseAtlasError(error), message }) : error
      }
    },
    moveTo: async (runtimeId) => {
      // A model picked on the other connection; a connection alone keeps the model, if it has it.
      const held = heldEnginePick(sessionId)

      try {
        const modelId =
          (held?.runtimeId === runtimeId ? held.picks.model : undefined) ??
          (await api.agentGetSessionConfig(sessionId, teamId)).options.find(
            (option) => option.kind === 'model',
          )?.currentValue

        if (!modelId) throw new Error('no model to keep')
        await pick(runtimeId, modelId)
      } catch (error) {
        toast.error(
          refusalText(error) ?? t('The change was not confirmed. Checking the current settings.'),
        )
      } finally {
        // Reads the settings again, also after a change that was not confirmed.
        window.dispatchEvent(new Event('nuphos:conversation-runtime-moved'))
      }
    },
  }
}
