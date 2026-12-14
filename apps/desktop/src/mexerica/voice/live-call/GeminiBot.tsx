import { useQuery } from '@tanstack/react-query'
import { Phone } from 'lucide-react'
import { useRef, useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { liveCallErrorText } from '../live-call-errors'
import { GEMINI_BOT_VERSION } from '../relay-contract'

import { chooseGeminiBot, closeGeminiBotAsk, geminiBotKey, useGeminiBotAsk } from './gemini-bot'

/** What allowing means, in plain words, the same wherever it shows. */
const botText = () =>
  t(
    'If you allow it, what you ask in a Gemini call goes to your Bot, and its answers are sent to Google to be spoken. They may quote the conversation, files, tool results and other people's data in them. Anything the microphone picks up, including other voices nearby, may be taken as your request to the Bot. On the free tier, Google may use this content to improve its products, including with human review. On the paid tier, it does not. If you do not allow it, a Gemini call only talks, as it does today.',
  )

/** Settings: whether Gemini calls may reach the Bot, and the button to change it. */
export function GeminiBotCard({ userId }: { userId: string }) {
  const [saving, setSaving] = useState(false)
  const choice = useQuery(
    {
      queryKey: geminiBotKey(userId),
      queryFn: () => window.api.mexericaGeminiBot(),
      retry: false,
    },
    queryClient,
  )
  const data = choice.data?.version === GEMINI_BOT_VERSION ? choice.data : undefined
  const choose = async (allowed: boolean) => {
    setSaving(true)
    try {
      await chooseGeminiBot(userId, GEMINI_BOT_VERSION, allowed)
    } catch (error) {
      toast.apiError(t('Could not save your choice'), error, {
        fallback: liveCallErrorText(undefined),
      })
      void choice.refetch()
    } finally {
      setSaving(false)
    }
  }

  // A server without this choice, or with one this app cannot show: nothing to offer.
  if (!data) return null

  return (
    <div role="note" className="space-y-1.5 rounded-lg bg-state-hover px-3 py-2">
      <p className="text-[12px] font-medium text-main">{t('Your Bot in Gemini calls')}</p>
      <p className="text-[12px] text-secondary">{botText()}</p>
      <p className="text-[12px] text-tertiary">
        {data.allowed ? t('You allowed this.') : t('Not allowed: Gemini calls only talk.')}
      </p>
      <Button
        size="xs"
        variant="secondary"
        disabled={saving}
        onClick={() => void choose(!data.allowed)}
      >
        {data.allowed ? t('Stop allowing') : t('Allow')}
      </Button>
    </div>
  )
}

/**
 * Before the first Gemini call: the person says whether it may reach their Bot. Either answer is
 * kept and the call starts; "Not now" keeps the call that only talks.
 */
export function GeminiBotDialog({ sessionId, userId }: { sessionId: string; userId: string }) {
  const ask = useGeminiBotAsk()
  const mine = ask?.sessionId === sessionId ? ask : null
  const allowed = useRef(false)
  const answer = async (yes: boolean) => {
    if (!mine) return
    await chooseGeminiBot(userId, mine.version, yes)
    mine.call()
  }

  return (
    <AppAlertDialog
      open={mine !== null}
      title={t('Let your Bot join Gemini calls?')}
      description={`${botText()} ${t('You can change this in Settings > Voice.')}`}
      icon={<Phone className="h-4 w-4" />}
      confirmLabel={t('Allow and call')}
      cancelLabel={t('Not now')}
      onConfirm={async () => {
        await answer(true)
        allowed.current = true
      }}
      onClose={() => {
        const declined = !allowed.current

        allowed.current = false
        closeGeminiBotAsk()
        // Closing without allowing is a no: it is kept, and the call that only talks starts.
        if (declined && mine)
          void chooseGeminiBot(userId, mine.version, false)
            .catch(() => undefined)
            .then(() => mine.call())
      }}
    />
  )
}
