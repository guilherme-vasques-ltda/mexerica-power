import { useQuery } from '@tanstack/react-query'
import { Phone } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { liveCallErrorText } from '../live-call-errors'
import { geminiTermsStep } from '../relay-contract'

import {
  acceptGeminiTerms,
  closeGeminiTermsAsk,
  geminiTermsKey,
  useGeminiTermsAsk,
} from './gemini-terms'

/** Google's terms in plain words, the same wherever they show. */
const termsText = () =>
  t(
    'On the free tier, Google may use what you say to improve its products, including with human review. On the paid tier, it does not.',
  )

/** Settings: the terms for Gemini calls, and whether this account accepted them. */
export function GeminiTermsCard({ userId }: { userId: string }) {
  const [accepting, setAccepting] = useState(false)
  const terms = useQuery(
    {
      queryKey: geminiTermsKey(userId),
      queryFn: () => window.api.mexericaGeminiTerms(),
      retry: false,
    },
    queryClient,
  )
  const accept = async (version: number) => {
    setAccepting(true)
    try {
      await acceptGeminiTerms(userId, version)
    } catch (error) {
      toast.apiError(t('Could not accept the terms'), error, {
        fallback: liveCallErrorText(undefined),
      })
      void terms.refetch()
    } finally {
      setAccepting(false)
    }
  }

  return (
    <div role="note" className="space-y-1.5 rounded-lg bg-state-hover px-3 py-2">
      <p className="text-[12px] font-medium text-main">{t("Google's terms for Gemini calls")}</p>
      <p className="text-[12px] text-secondary">{termsText()}</p>
      {terms.data && geminiTermsStep(terms.data) === 'upgrade' ? (
        <p className="text-[12px] text-tertiary">{liveCallErrorText('voice_relay_upgrade')}</p>
      ) : terms.data?.accepted ? (
        <p className="text-[12px] text-tertiary">{t('You accepted these terms.')}</p>
      ) : (
        terms.data && (
          <Button
            size="xs"
            variant="secondary"
            disabled={accepting}
            onClick={() => void accept(terms.data.version)}
          >
            {t('Accept')}
          </Button>
        )
      )}
    </div>
  )
}

/** Before a Gemini call: on the first one, or when the terms changed, the call waits for this. */
export function GeminiTermsDialog({ sessionId, userId }: { sessionId: string; userId: string }) {
  const ask = useGeminiTermsAsk()
  const mine = ask?.sessionId === sessionId ? ask : null

  return (
    <AppAlertDialog
      open={mine !== null}
      title={t("Google's terms for Gemini calls")}
      description={`${termsText()} ${t('The call starts once you accept.')}`}
      icon={<Phone className="h-4 w-4" />}
      confirmLabel={t('Accept and call')}
      onConfirm={async () => {
        if (!mine) return
        await acceptGeminiTerms(userId, mine.version)
        mine.call()
      }}
      onClose={closeGeminiTermsAsk}
    />
  )
}
