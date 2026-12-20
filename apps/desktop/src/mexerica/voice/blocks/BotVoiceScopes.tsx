import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'
import { useBotArea, useBotAreaList } from '../use-bot-voice-areas'

import { AreaEditors } from './BotAreaEditor'
import { BotLiveChoices } from './BotLiveChoices'
import { BotReadChoices } from './BotReadChoices'
import { advertisedLiveValue, advertisedReadValue } from './bot-voice-options'

import type { AgentConversation } from '../../../api/agent-types'
import type { BotVoiceAreasOffer } from '../bot-voice-area-offer'
import type { Area } from '../bot-voice-areas'
import type { VoiceCapabilities, VoiceKey } from '../contract'

function ReadSwitch({
  area,
  enabled,
  set,
  busy,
}: {
  area: 'readAloud' | 'live'
  enabled: boolean
  set: (next: boolean) => void
  busy: boolean
}) {
  const label = area === 'readAloud' ? t('Read aloud') : t('Live conversation')

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[13px] font-semibold text-primary">{label}</span>
      <Switch label={label} checked={enabled} onChange={set} disabled={busy} />
    </div>
  )
}

export type ScopeProps = {
  userId: string
  teamId: string
  offer: BotVoiceAreasOffer
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  selected?: AgentConversation
  botIds: string[]
}

function useScopedEditor<A extends Area>(
  { userId, teamId, selected, botIds }: ScopeProps,
  area: A,
  active: boolean,
) {
  const list = useBotAreaList(userId, teamId, area, botIds, active)
  const one = useBotArea(
    userId,
    teamId,
    area,
    selected?.sessionId ?? '',
    active && Boolean(selected),
  )
  const slots = botIds.flatMap((botId) => {
    const view = list.data?.get(botId)

    return view ? [{ botId, ifRevision: view.revision }] : []
  })

  return {
    userId,
    teamId,
    area,
    slots,
    bot: selected,
    view: one.data,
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
      fields={(value, update, busy) => (
        <div className="space-y-4">
          <ReadSwitch
            area="readAloud"
            enabled={value.enabled}
            set={(enabled) => update({ ...value, enabled })}
            busy={busy}
          />
          {value.enabled ? (
            <BotReadChoices {...props} busy={busy} value={value} update={update} />
          ) : (
            <p className="text-[12px] text-secondary">{t('Replies will not be read aloud.')}</p>
          )}
        </div>
      )}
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
      fields={(value, update, busy) => (
        <div className="space-y-4">
          <ReadSwitch
            area="live"
            enabled={value.enabled}
            set={(enabled) => update({ ...value, enabled })}
            busy={busy}
          />
          {value.enabled ? (
            <BotLiveChoices {...props} busy={busy} value={value} update={update} />
          ) : (
            <p className="text-[12px] text-secondary">{t('Calls with these Bots are off.')}</p>
          )}
        </div>
      )}
    />
  )
}

export function ToolScope(props: ScopeProps & { active: boolean }) {
  const context = useScopedEditor(props, 'tools', props.active && Boolean(props.offer.tools))

  if (!props.offer.tools) return null
  const canTranslate = props.offer.tools.translation

  return (
    <AreaEditors
      {...context}
      normalize={(value) => (canTranslate ? value : { ...value, translation: false })}
      fields={(value, update, busy) => (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-primary">
              {t('Transcribe audio and video')}
            </span>
            <Switch
              label={t('Transcribe audio and video')}
              checked={value.transcription}
              disabled={busy}
              onChange={(transcription) => update({ ...value, transcription })}
            />
          </div>
          {canTranslate && (
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[13px] font-semibold text-primary">
                  {t('Translate the transcript')}
                </span>
                <p className="mt-1 text-[12px] text-secondary">
                  {t('After transcription, ask the Bot to translate the text in the conversation.')}
                </p>
              </div>
              <Switch
                label={t('Translate the transcript')}
                checked={value.translation}
                disabled={busy}
                onChange={(translation) => update({ ...value, translation })}
              />
            </div>
          )}
        </div>
      )}
    />
  )
}
