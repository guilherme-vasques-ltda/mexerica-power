import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { liveCallKeyRevision, liveCallOptionsKey } from '../realtime-contract'
import { voiceLabel } from '../speech-voices'
import { useBotArea } from '../use-bot-voice-areas'
import { useVoiceKeysQuery, voiceKey } from '../use-voice'

import { keepBotVoice, keepUsualVoice, nextVoice } from './keep-voice'
import { liveCalls } from './store'

import type { CallState } from './state'

/** Whose voice the next call changes. It shows while the voices load too, so the pace above stays put. */
const VoiceNote = ({ own }: { own: boolean }) => (
  <p className="m-0 text-[12px] leading-[18px] text-secondary">
    {own
      ? t('From the next call with this Bot.')
      : t(
          'From the next call. This is your usual voice, so it also changes for Bots with no voice of their own.',
        )}
  </p>
)

/** The voices of the provider in use; the one marked is the one the next call has. */
export function VoiceChoices({
  voices,
  voice,
  own,
  pick,
}: {
  voices: string[]
  voice: string
  own: boolean
  pick: (voice: string) => void
}) {
  // A saved voice the provider no longer lists still shows as what it is.
  const listed = voices.includes(voice) ? voices : [voice, ...voices]

  return (
    <>
      <AppSelect
        size="sm"
        triggerClassName="w-full"
        contentClassName="!max-h-[min(var(--available-height),18rem)]"
        ariaLabel={t('Voice')}
        value={voice}
        options={listed.map((value) => ({
          value,
          label: voiceLabel(value),
          disabled: !voices.includes(value),
        }))}
        onValueChange={pick}
      />
      <VoiceNote own={own} />
    </>
  )
}

/** Another voice, picked during a call and kept for the next one: the call in progress keeps its own. */
export function CallVoiceChoices({ state }: { state: CallState }) {
  const { provider, sessionId } = state
  const userId = useCurrentUser()?.id ?? ''
  const request = liveCalls.lastRequest()
  const teamId = request?.teamId ?? ''
  const fromBot = request?.useBotSettings === true
  const area = useBotArea(userId, teamId, 'live', sessionId, fromBot)
  const live = area.data?.value
  const own = Boolean(live?.choice)
  const keys = useVoiceKeysQuery(userId, true).data
  const source = live?.choice?.provider ?? provider
  const options = useQuery(
    {
      queryKey: liveCallOptionsKey(voiceKey(userId), source, liveCallKeyRevision(keys, source)),
      queryFn: () => window.api.mexericaLiveCallOptions(source),
      enabled: Boolean(keys) && (!fromBot || Boolean(live)),
      staleTime: 24 * 60 * 60 * 1000,
      retry: false,
    },
    queryClient,
  )
  const [saving, setSaving] = useState<string>()
  // The usual voice lives in this computer's storage, which tells no one that it changed.
  const [usual, setUsual] = useState<string>()

  if (options.isError || (fromBot && area.isError))
    return (
      <p role="status" className="m-0 text-[12px] text-secondary">
        {t('Could not load the voices')}
      </p>
    )
  const { data } = options
  const voice = data && nextVoice(userId, data, live)

  if (!data || !voice)
    return (
      <>
        <p className="m-0 min-h-8 text-[12px] text-secondary">{t('Loading…')}</p>
        {(!fromBot || live) && <VoiceNote own={own} />}
      </>
    )
  // The list stays on while it saves, so the keyboard keeps its place; another pick waits for the end.
  const keep = async (next: string) => {
    if (saving !== undefined) return
    setSaving(next)
    try {
      if (own) await keepBotVoice(userId, teamId, sessionId, source, next)
      else {
        keepUsualVoice(userId, data, next)
        setUsual(next)
      }
    } catch {
      toast.error(t('Could not save the voice'))
    } finally {
      setSaving(undefined)
    }
  }

  return (
    <VoiceChoices
      voices={data.voices}
      voice={saving ?? (own ? voice : (usual ?? voice))}
      own={own}
      pick={(next) => void keep(next)}
    />
  )
}
