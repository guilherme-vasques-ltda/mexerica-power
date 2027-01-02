import { Check } from 'lucide-react'
import { useEffect, useRef } from 'react'

import {
  chooseAgent,
  newChatChoiceKey,
  readNewChatChoice,
  saveNewChatChoice,
} from '../../components/agent/panel/newChatChoice'
import { t } from '../../i18n'
import { LocalAgentSetupCards } from '../../views/onboarding/setup/LocalAgentsStep'
import { hasComputer } from '../computer/here'
import { ConnectAiSection } from '../connect-ai/ConnectAiSection'

import { ComputerRow } from './ComputerRow'
import { useFirstUse } from './useFirstUse'

/**
 * "Connect your AI", the one place a new account finishes its way to a first answer: the
 * Claude or ChatGPT subscription it already has, an API key, or IA do Mexerica where the server
 * offers it. This computer comes first when it is not connected, since nothing runs without it.
 * `onReady` fires once, the moment an AI becomes ready while this is open.
 */
export function ConnectAiStep({
  teamId,
  onReady,
}: {
  teamId: string | undefined
  onReady?: () => void
}) {
  const { ai, computer } = useFirstUse(teamId)
  const wasReady = useRef(ai)

  useEffect(() => {
    if (ai && !wasReady.current) onReady?.()
    wasReady.current = ai
  }, [ai, onReady])

  return (
    <div className="space-y-5">
      {!hasComputer() && !ai ? (
        <p className="text-[13px] leading-relaxed text-secondary">
          {t(
            'Connect your AI in the Mexerica app on a computer, then come back here to create your Agents.',
          )}
        </p>
      ) : (
        <p className="text-[13px] leading-relaxed text-secondary">
          {t('Pick how your Bots will think. You can change it later.')}
        </p>
      )}
      {hasComputer() && computer !== 'ready' && <ComputerRow link={computer} />}
      {hasComputer() && (
        <>
          <section className="space-y-2">
            <h3 className="text-[12px] font-medium uppercase tracking-wide text-tertiary">
              {t('Your Claude or ChatGPT subscription')}
            </h3>
            <LocalAgentSetupCards teamId={teamId} />
          </section>
          <section className="space-y-2">
            <h3 className="text-[12px] font-medium uppercase tracking-wide text-tertiary">
              {t('Or another AI')}
            </h3>
            <ConnectAiSection
              teamId={teamId}
              bare
              onConnected={(runtimeId) => {
                const key = newChatChoiceKey(teamId, 'bot')

                saveNewChatChoice(key, chooseAgent(readNewChatChoice(key), runtimeId))
              }}
            />
          </section>
        </>
      )}
      {ai && (
        <p className="flex items-center gap-2 text-[13px] text-success" role="status">
          <Check className="size-4" aria-hidden="true" />
          {t('Your AI is connected')}
        </p>
      )}
    </div>
  )
}
