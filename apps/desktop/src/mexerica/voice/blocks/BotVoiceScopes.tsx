import { t } from '../../../i18n'
import { useBotArea, useBotAreaList } from '../use-bot-voice-areas'

import { advertisedLiveValue, advertisedReadValue } from './bot-voice-options'
import { AreaEditors, LabeledVoiceSwitch } from './BotAreaEditor'
import { BotLiveChoices } from './BotLiveChoices'
import { BotReadChoices } from './BotReadChoices'

import type { Area } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { AgentConversation } from '../../../api/agent-types'
import type { BotVoiceAreasOffer } from '../bot-voice-area-offer'
import type { VoiceCapabilities, VoiceKey } from '../contract'
import type { ReactNode } from 'react'

export type ScopeProps = {
  userId: string
  teamId: string
  offer: BotVoiceAreasOffer
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  selected?: AgentConversation
  botIds: string[]
  botLabels: Record<string, string>
  portrait: ReactNode
}

function useScopedEditor<A extends Area>(
  { userId, teamId, selected, botIds, botLabels, voice }: ScopeProps,
  area: A,
  active: boolean,
) {
  const reserveVersion: 1 | undefined =
    area === 'readAloud' && voice.reserve?.readAloud ? 1 : undefined
  const list = useBotAreaList(userId, teamId, area, botIds, active, reserveVersion)
  const one = useBotArea(
    userId,
    teamId,
    area,
    selected?.sessionId ?? '',
    active && Boolean(selected),
    reserveVersion,
  )
  const slots = botIds.flatMap((botId) => {
    const view = list.data?.get(botId)

    return view ? [{ botId, ifRevision: view.revision }] : []
  })
  const first = botIds[0] ? list.data?.get(botIds[0]) : undefined
  const bulkReserve =
    first?.reserve &&
    slots.length === botIds.length &&
    slots.every(
      ({ botId }) =>
        JSON.stringify(list.data?.get(botId)?.reserve) === JSON.stringify(first.reserve),
    )
      ? first.reserve
      : null

  return {
    userId,
    teamId,
    area,
    slots,
    bot: selected,
    view: one.data,
    initialView: first,
    reserveVersion,
    bulkReserve,
    anyBulkReserve: slots.some(({ botId }) => Boolean(list.data?.get(botId)?.reserve)),
    botLabels,
    fallback: selected
      ? one.isError
      : list.isError || Boolean(list.data && slots.length < botIds.length),
    listed: botIds.length,
    active,
  }
}

export function ReadScope(props: ScopeProps & { active: boolean }) {
  const context = useScopedEditor(props, 'readAloud', props.active)

  return (
    <AreaEditors
      {...context}
      normalize={(value) => advertisedReadValue(props.offer, value)}
      enabled={(value) => value.enabled}
      setEnabled={(value, enabled) => ({ ...value, enabled })}
      fields={(value, update, busy, reserve) =>
        value.enabled || reserve?.hasSaved ? (
          <BotReadChoices {...props} busy={busy} value={value} update={update} reserve={reserve} />
        ) : (
          <p className="text-[12px] text-secondary">{t('Replies will not be read aloud.')}</p>
        )
      }
    />
  )
}

export function LiveScope(props: ScopeProps & { active: boolean }) {
  const context = useScopedEditor(props, 'live', props.active && Boolean(props.voice.relay))

  if (!props.voice.relay) return null

  return (
    <AreaEditors
      {...context}
      normalize={(value) => advertisedLiveValue(props.offer, props.voice, value)}
      enabled={(value) => value.enabled}
      setEnabled={(value, enabled) => ({ ...value, enabled })}
      fields={(value, update, busy) =>
        value.enabled ? (
          <BotLiveChoices {...props} busy={busy} value={value} update={update} />
        ) : (
          <p className="text-[12px] text-secondary">{t('Calls with these Bots are off.')}</p>
        )
      }
    />
  )
}

export function ToolScope(
  props: ScopeProps & { active: boolean; settings: (permissions: ReactNode) => ReactNode },
) {
  const context = useScopedEditor(props, 'tools', props.active && Boolean(props.offer.tools))

  if (!props.offer.tools) return <>{props.settings(null)}</>
  const canTranslate = props.offer.tools.translation

  return (
    <AreaEditors
      {...context}
      normalize={(value) => (canTranslate ? value : { ...value, translation: false })}
      enabled={(value) => value.transcription}
      setEnabled={(value, transcription) => ({ ...value, transcription })}
      fields={(value, update, busy) =>
        props.settings(
          canTranslate && (
            <section className="border-t border-line-control py-4">
              <h3 className="text-[15px] font-semibold text-primary">
                {props.selected?.title
                  ? t('What {bot} can do', { bot: props.selected.title })
                  : t('What Bots can do')}
              </h3>
              <div className="mt-3 flex items-center justify-between gap-3">
                <div>
                  <span className="text-[14px] font-semibold text-primary">
                    {t('Translate the transcript')}
                  </span>
                  <p className="max-w-[55ch] text-[13px] leading-[1.45] text-secondary">
                    {t(
                      'After transcription, ask in the conversation: “Translate to Spanish.” Translation uses Mamute.',
                    )}
                  </p>
                </div>
                <LabeledVoiceSwitch
                  label={t('Translate the transcript')}
                  checked={value.translation}
                  disabled={busy}
                  onChange={(translation) => update({ ...value, translation })}
                />
              </div>
            </section>
          ),
        )
      }
    />
  )
}
