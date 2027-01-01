// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { t } from '../../i18n'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { useThisComputer } from '../../hooks/useThisComputer'
import { withEngine } from '../../mexerica/chat/chatEngine'
import { useConnectAiCard, useLegacyAiLinks } from '../../mexerica/connect-ai/state'
import { EngineChoice } from '../../mexerica/engine/EngineChoice'
import { PiMove } from '../../mexerica/engine/PiMove'
import { botConnectionOptions } from '../../mexerica/engine/legacyChoices'
import { useEngineEnabled } from '../../mexerica/engine/useEngineEnabled'
import { RuntimeUsageRows } from '../../views/settings/RuntimeUsageBar'
import { AgentProviderIcon } from '../agent/panel/icons'
import { ModelSelector } from '../agent/panel/ModelSelector'
import { RuntimeSelector } from '../agent/panel/RuntimeSelector'
import { threadRuntimeName } from '../agent/panel/threadBadges'
import { useSessionConfig } from '../agent/panel/useSessionConfig'
import { SummaryRow, SummarySection } from '../agent/summary/ChatSummaryRows'

import type { AgentProvider } from '../../types/runtime'
import type { RuntimeControl } from '../agent/panel/RuntimeSelector'

/**
 * Where a Bot runs and the model it answers with, in its details: the pickers its chat's composer
 * had, each opening under its row. Only the owner changes them; anyone else reads them.
 */
export function BotRuntimeSection({
  teamId,
  bot,
  runtime,
  listed,
  owned,
  readable,
}: {
  teamId: string
  bot: string
  /** The owner's control of the Bot's runtime; undefined for anyone else, or until it loads. */
  runtime: RuntimeControl | undefined
  /** The sidebar's row of the Bot, for what a teammate reads. */
  listed:
    | {
        agentRuntime?: AgentProvider
        runtimeId?: string
        runtimeLabel?: string
        engineReturnRuntimeId?: string
      }
    | undefined
  owned: boolean
  /** Whether the viewer may read the Bot's own settings; the server hides them from other group members. */
  readable: boolean
}) {
  const model = useSessionConfig(
    readable
      ? { sessionId: bot, teamId, runtimeId: runtime?.value?.id ?? listed?.runtimeId }
      : undefined,
    false,
  )
  const provider = runtime?.value?.provider ?? listed?.agentRuntime
  const card = useConnectAiCard(listed?.runtimeId)
  const runtimeId = runtime?.value?.id ?? listed?.runtimeId
  const enabled = useEngineEnabled()
  const here = useThisComputer()
  const local = useLocalRuntimeState()
  const { data: links } = useLegacyAiLinks()
  const options = runtime
    ? botConnectionOptions(
        runtime.options ?? [],
        here,
        links,
        local?.agents.opencode?.cli?.installed === true,
        undefined,
      ).rows
    : []

  // Mexerica: the model row opens the composer's picker; the runtime row can move within the same provider.
  const ownRuntime =
    owned && runtime && provider !== 'mexerica-engine' ? { ...runtime, options } : undefined
  const picker = withEngine(model, ownRuntime, () => {})

  const place = card ? listed?.runtimeLabel : threadRuntimeName(provider, listed?.runtimeLabel)

  if (!enabled && provider === 'mexerica-engine') return null
  if (owned && !runtime && provider !== 'mexerica-engine') return null

  return (
    <SummarySection title={t('Where it runs')}>
      {ownRuntime ? (
        <RuntimeSelector {...ownRuntime} asRow rowFooter={usage(runtime)} />
      ) : (
        <SummaryRow
          icon={
            <AgentProviderIcon
              provider={provider}
              runtimeId={listed?.runtimeId}
              className="size-3.5"
            />
          }
          label={t('Where it runs')}
          title={place ?? undefined}
          note={<span className="block max-w-36 truncate">{place}</span>}
        />
      )}
      {enabled &&
        runtimeId &&
        (provider === 'opencode' || provider === 'pi' || provider === 'mexerica-engine') && (
          <EngineChoice
            key={runtimeId}
            teamId={teamId}
            bot={bot}
            runtimeId={runtimeId}
            owned={owned}
            embeddedBot={provider === 'mexerica-engine'}
            disabled={runtime?.selectDisabled || model.saving}
            model={model.data?.options.find((option) => option.kind === 'model')?.currentValue}
          />
        )}
      {enabled && owned && runtimeId && (provider === 'pi' || provider === 'mexerica-engine') && (
        <PiMove
          key={`move-${runtimeId}`}
          teamId={teamId}
          bot={bot}
          runtimeId={runtimeId}
          disabled={runtime?.selectDisabled || model.saving}
        />
      )}
      <ModelSelector
        control={picker}
        disabled={!owned}
        disabledHint={owned ? undefined : t('Only the owner can change model settings.')}
        asRow
      />
    </SummarySection>
  )
}

/** #3252: what is left of each usage window, as the Task composer's runtime menu shows it, under
 *  the Runtime row so it is lit and opened with it. */
function usage(runtime: RuntimeControl | undefined) {
  const id = runtime?.value?.id
  const quota = id ? runtime?.quotas?.get(id) : undefined

  return (
    quota && (
      <span className="block min-w-0 pb-2">
        <RuntimeUsageRows quota={quota} fluid />
      </span>
    )
  )
}
