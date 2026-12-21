import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'

import { agentSessionsQuery } from '../../../components/sidebar/agentSessions'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'
import { isBotRow } from '../../../lib/agentAvatarChoices'
import { queryClient } from '../../../lib/query/client'
import { audioServiceState, chosenTools, withMode, withPicked, withTool } from '../audio-tools'
import { VOICE_PROVIDER_INFO } from '../providers'
import { SettingsRow } from '../SettingsCard'
import { useAudioChoice, useSaveAudioChoice } from '../use-audio-tools'

import { VoiceTag } from './VoiceTag'

import type { AudioTool, AudioToolsChoice, AudioToolsOffer } from '../audio-tools'
import type { VoiceKey, VoiceProvider } from '../contract'

const AUDIO_TOOL_TEXT: Record<AudioTool, () => { name: string; does: string }> = {
  speech: () => ({
    name: t('Make speech audio'),
    does: t('The Bot hands back an audio file read with one of your account voices.'),
  }),
  sound_effects: () => ({
    name: t('Sound effects'),
    does: t('Sounds from a short description, like rain, a door or applause.'),
  }),
  clean_audio: () => ({
    name: t('Clean up a recording'),
    does: t("Takes background noise out of a recording in the Bot's files."),
  }),
}

const STATE_TAG = {
  connect: () => <VoiceTag tone="attention">{t('Not connected|audioTools')}</VoiceTag>,
  off: () => <VoiceTag tone="soon">{t('Off|audioTools')}</VoiceTag>,
  on: () => <VoiceTag tone="good">{t('Active')}</VoiceTag>,
}

/** The person's own Bots in this team, to pick some of them. */
function useOwnBots(teamId: string, enabled: boolean) {
  const rows = useQuery({ ...agentSessionsQuery(teamId), enabled }, queryClient).data

  return (rows ?? []).filter(
    (row) => isBotRow(row) && row.isOwner !== false && !row.group && row.kind !== 'channel',
  )
}

/** One service in the audio tools block: its switch, its tools, its guide and which Bots. */
export function AudioServiceCard({
  userId,
  teamId,
  service,
  offer,
  keys,
  onConnect,
}: {
  userId: string
  teamId: string
  service: VoiceProvider
  offer: AudioToolsOffer
  keys: VoiceKey[] | undefined
  onConnect?: () => void
}) {
  const hasKey = Boolean(keys?.some((key) => key.provider === service && key.status === 'ok'))
  const choice = useAudioChoice(userId, teamId, service, true).data
  const save = useSaveAudioChoice(userId, teamId, service)
  const bots = useOwnBots(teamId, choice?.bots.mode === 'some')

  if (!choice) return null
  const state = audioServiceState(choice, hasKey)
  const name = VOICE_PROVIDER_INFO[service].name
  const change = (next: AudioToolsChoice) => save.mutate(next)
  const busy = save.isPending
  const tools = chosenTools(offer, choice)
  const picked = choice.bots.mode === 'some' ? choice.bots.ids : []

  return (
    <SettingsRow
      label={name}
      description={
        <span className="flex flex-wrap items-center gap-2">
          {state === 'connect' && !onConnect ? (
            <VoiceTag tone="soon">
              {keys === undefined ? t('Loading your saved keys…') : t('Not available')}
            </VoiceTag>
          ) : (
            STATE_TAG[state]()
          )}
          {state === 'connect' && onConnect ? (
            <Button size="xs" variant="secondary" onClick={onConnect} aria-haspopup="dialog">
              {t('Connect {name}', { name })}
            </Button>
          ) : state !== 'connect' ? (
            <span>
              {state === 'off'
                ? t('Your Bots do not use it.')
                : choice.bots.mode === 'all'
                  ? t('{count} tools · every Bot', { count: tools.length })
                  : t('{count} tools · {bots} Bots', {
                      count: tools.length,
                      bots: picked.length,
                    })}
            </span>
          ) : null}
        </span>
      }
      control={
        <Switch
          checked={choice.enabled}
          disabled={busy || (!hasKey && !choice.enabled)}
          label={t('Use {name} with Bots', { name })}
          onChange={(enabled) => change({ ...choice, enabled })}
        />
      }
    >
      {choice.enabled && hasKey && (
        <>
          <SettingsRow
            label={t('Which Bots can use it')}
            description={
              choice.bots.mode === 'all'
                ? t('All of them, also the ones you create later.')
                : t('Only the ones picked below.')
            }
            control={
              <AppSelect
                size="sm"
                className="w-32"
                value={choice.bots.mode}
                options={[
                  { value: 'all', label: t('All|audioBots') },
                  { value: 'some', label: t('Some|audioBots') },
                ]}
                onValueChange={(mode) => change(withMode(choice, mode as 'all' | 'some'))}
                ariaLabel={t('Which Bots can use it')}
              />
            }
          />
          {choice.bots.mode === 'some' && (
            <div className="flex flex-wrap gap-1.5 px-4">
              {bots.map((bot) => {
                const on = picked.includes(bot.sessionId)

                return (
                  <button
                    key={bot.sessionId}
                    type="button"
                    aria-pressed={on}
                    disabled={busy}
                    onClick={() => change(withPicked(choice, bot.sessionId, !on))}
                    className={clsx(
                      'max-w-48 truncate rounded-full border px-2.5 py-1 text-[12px] outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
                      on
                        ? 'border-action-primary bg-action-primary/10 text-main'
                        : 'border-line-control bg-surface-muted text-secondary',
                    )}
                  >
                    {bot.title || t('Bot|deviceApps')}
                  </button>
                )
              })}
              {picked.length === 0 && (
                <p className="w-full text-[12px] text-warning">
                  {t('No Bot picked: no one uses this service.')}
                </p>
              )}
            </div>
          )}
          {offer.tools.map((tool) => {
            const text = AUDIO_TOOL_TEXT[tool]()

            return (
              <SettingsRow
                key={tool}
                label={text.name}
                description={text.does}
                control={
                  <Switch
                    checked={choice.tools.includes(tool)}
                    disabled={busy}
                    label={text.name}
                    onChange={(on) => change(withTool(choice, tool, on))}
                  />
                }
              />
            )
          })}
          <SettingsRow
            label={t('How to use {name}', { name })}
            description={t(
              'A short guide that teaches the Bot when to use these tools, their limits and to ask before long work.',
            )}
            control={
              <Switch
                checked={choice.skill}
                disabled={busy}
                label={t('How to use {name}', { name })}
                onChange={(skill) => change({ ...choice, skill })}
              />
            }
          />
        </>
      )}
    </SettingsRow>
  )
}
