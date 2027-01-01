// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Bot, Check, Loader2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import {
  chooseAgent,
  newChatChoiceKey,
  readNewChatChoice,
  saveNewChatChoice,
} from '../../components/agent/panel/newChatChoice'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { BergaError, openBergaChat } from '../../mexerica/berga/client'
import { markNeedsComputer, rememberBergaSession } from '../../mexerica/berga/shell'
import { hasComputer } from '../../mexerica/computer/here'
import { ConnectAiSection } from '../../mexerica/connect-ai/ConnectAiSection'
import { useMexericaAiModels } from '../../mexerica/connect-ai/mexerica-ai-offer'
import { useEngineCapability } from '../../mexerica/engine/useEngineEnabled'
import { ComputerRow } from '../../mexerica/first-use/ComputerRow'
import { MexeriquinhaImage } from '../../mexerica/MexeriquinhaImage'

import { LocalAgentSetupCards } from './setup/LocalAgentsStep'
import { useOnboardingTeam, useWakeReadiness } from './useWakeBerga'

import type { AtlasTeam } from '../../types'

function BergaAside({ awake }: { awake: boolean }) {
  const promises = [
    t('Understands your routine and suggests only the Bots you need'),
    t('Every Bot starts without external access until you allow it'),
    t('Delegates work and asks for your OK before sending anything out'),
  ]

  return (
    <aside className="flex flex-col justify-between gap-6 rounded-2xl border border-line-control bg-surface-raised p-7 text-left">
      <div className="space-y-5">
        <span className="inline-flex items-center rounded-full border border-line-control bg-surface-muted px-2.5 py-0.5 text-[12px] font-medium text-secondary">
          {t('Last step')}
        </span>
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <MexeriquinhaImage
            art="berga"
            state={awake ? 'livre' : 'dormindo'}
            animate
            size={120}
            className="size-[120px] object-contain"
          />
          <div className="space-y-1">
            <h1 className="text-[22px] font-semibold leading-tight text-primary">
              {awake ? t('Berga is awake') : t('Wake up Berga')}
            </h1>
            <p className="text-[13px] font-medium text-secondary">{t('CEO of your team')}</p>
          </div>
        </div>
        <ul className="space-y-2.5 text-[13px] leading-relaxed text-secondary">
          {promises.map((line) => (
            <li key={line} className="flex items-start gap-2.5">
              <Check
                className="mt-0.5 size-4 shrink-0 text-status-success"
                strokeWidth={2}
                aria-hidden
              />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-[12px] leading-relaxed text-tertiary">
        {t('You can connect other computers, your phone, or a VPS anytime after entering.')}
      </p>
    </aside>
  )
}

function ManagedAiComingSoon() {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line-control bg-surface-muted px-3.5 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <Bot className="size-4 shrink-0 text-tertiary" strokeWidth={1.8} aria-hidden />
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-primary">{t('Mexerica AI')}</p>
          <p className="truncate text-[12px] text-tertiary">
            {t('Built-in AI with no extra accounts needed')}
          </p>
        </div>
      </div>
      <span className="shrink-0 rounded-full border border-line-control bg-surface-raised px-2 py-0.5 text-[12px] font-medium text-tertiary">
        {t('Coming soon')}
      </span>
    </div>
  )
}

/**
 * Single post-consent step of Onboarding v4: connect an AI subscription or API key to wake up
 * Berga (the team's CEO), auto-skip straight to Berga's chat if an AI is already connected, or
 * enter the workspace freely without connecting an AI yet.
 */
export function WakeBergaStep({
  userId,
  dismissable = false,
  onCreateWorkspace,
  onFinish,
}: {
  userId?: string
  dismissable?: boolean
  onCreateWorkspace: (name: string) => Promise<AtlasTeam>
  onFinish: (teamId: string, channelId?: string) => void
}) {
  const { teamId, error, retry } = useOnboardingTeam(onCreateWorkspace)
  const [connectedHere, setConnectedHere] = useState(false)
  const [entering, setEntering] = useState(false)
  const autoEntered = useRef(false)
  const cancelled = useRef(false)
  const { ai, computer, loading } = useWakeReadiness(teamId, connectedHere)
  const { available: engineEnabled } = useEngineCapability()
  const managedModels = useMexericaAiModels(engineEnabled).data ?? []
  const managedOffered = engineEnabled && managedModels.length > 0

  useEffect(() => {
    cancelled.current = false

    return () => {
      cancelled.current = true
    }
  }, [])

  const enterBerga = useCallback(
    async (resolvedTeamId: string) => {
      setEntering(true)
      let timeoutId: ReturnType<typeof setTimeout> | undefined

      try {
        const sessionId = await Promise.race([
          openBergaChat(resolvedTeamId, locale),
          new Promise<never>((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error('timeout')), 15_000)
          }),
        ])

        if (cancelled.current) return
        if (userId) {
          markNeedsComputer(resolvedTeamId, userId, false)
          rememberBergaSession(resolvedTeamId, userId, sessionId)
        }
        onFinish(resolvedTeamId, sessionId)
      } catch (err) {
        if (userId && err instanceof BergaError && err.status === 409) {
          markNeedsComputer(resolvedTeamId, userId, true)
        }
        if (!cancelled.current) onFinish(resolvedTeamId)
      } finally {
        if (timeoutId !== undefined) clearTimeout(timeoutId)
      }
    },
    [onFinish, userId],
  )

  useEffect(() => {
    if (dismissable || loading || !ai || !teamId || autoEntered.current || entering) return
    autoEntered.current = true
    void enterBerga(teamId)
  }, [ai, dismissable, enterBerga, entering, loading, teamId])

  if (entering) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="mx-auto flex w-full max-w-[420px] flex-col items-center gap-4 py-12 text-center"
      >
        <MexeriquinhaImage
          art="berga"
          state="livre"
          animate
          size={96}
          className="size-24 object-contain"
        />
        <div className="flex items-center gap-2 text-[14px] font-medium text-primary">
          <Loader2 className="size-4 animate-spin text-tertiary" aria-hidden />
          <span>{t('Waking up Berga…')}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto grid w-full max-w-[920px] gap-6 lg:grid-cols-[330px_1fr]">
      <BergaAside awake={ai} />

      <section className="flex flex-col justify-between gap-5 rounded-2xl border border-line-control bg-surface-raised p-7 text-left">
        <div className="space-y-5">
          <div className="space-y-1">
            <h2 className="text-[18px] font-semibold text-primary">
              {t('Connect an AI to wake up Berga')}
            </h2>
            {hasComputer() || ai ? (
              <p className="text-[13px] leading-relaxed text-secondary">
                {t(
                  'Use your existing Claude or ChatGPT plan, or paste an API key. You can change this anytime.',
                )}
              </p>
            ) : (
              <p className="text-[13px] leading-relaxed text-secondary">
                {t(
                  'Connect your AI in the Mexerica app on a computer, then come back here to create your Agents.',
                )}
              </p>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl border border-line-control bg-surface-muted px-3.5 py-2.5 text-[12.5px] text-status-attention"
            >
              <span>{t('We couldn’t create your team. Try again.')}</span>
              <Button size="xs" variant="secondary" onClick={retry}>
                {t('Retry')}
              </Button>
            </div>
          )}

          {hasComputer() && computer !== 'ready' && <ComputerRow link={computer} />}

          {hasComputer() && (
            <>
              <div className="space-y-2">
                <h3 className="text-[12px] font-medium text-tertiary">
                  {t('Your Claude or ChatGPT subscription')}
                </h3>
                <LocalAgentSetupCards teamId={teamId} />
              </div>

              <div className="space-y-2">
                <h3 className="text-[12px] font-medium text-tertiary">{t('Or another AI')}</h3>
                <ConnectAiSection
                  teamId={teamId}
                  bare
                  onConnected={(runtimeId) => {
                    const key = newChatChoiceKey(teamId, 'bot')

                    saveNewChatChoice(key, chooseAgent(readNewChatChoice(key), runtimeId))
                    setConnectedHere(true)
                  }}
                />
              </div>
            </>
          )}

          {!managedOffered && <ManagedAiComingSoon />}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-control pt-4">
          {ai ? (
            <Button
              size="lg"
              disabled={!teamId}
              onClick={() => {
                if (teamId) void enterBerga(teamId)
              }}
              className="titlebar-no-drag ml-auto"
            >
              {t('Talk to Berga')}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              disabled={!teamId}
              onClick={() => {
                if (teamId) onFinish(teamId)
              }}
              className="titlebar-no-drag ml-auto text-secondary hover:text-primary"
            >
              {t('Explore without connecting AI')}
            </Button>
          )}
        </div>
      </section>
    </div>
  )
}
