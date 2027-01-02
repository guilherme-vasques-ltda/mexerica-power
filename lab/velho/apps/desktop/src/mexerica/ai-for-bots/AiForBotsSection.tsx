import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { SectionHeader } from '../../views/settings/shared'
import { EquivalentModelsSection } from '../ai-fallback/EquivalentModelsSection'
import { AutoCompactionSection } from '../auto-compaction/AutoCompactionSection'
import { bergaCapabilitiesQuery } from '../berga/queries'
import { cardName } from '../connect-ai/cardName'
import { ConnectAiSection } from '../connect-ai/ConnectAiSection'
import { useMexericaAiModels } from '../connect-ai/mexerica-ai-offer'
import { PlanRuntimeCards } from '../connect-ai/PlanRuntimeCards'
import { useConnectAiLinks } from '../connect-ai/state'
import { usePiConnections } from '../connect-ai/usePiConnections'
import { DelegationGuidePage } from '../delegation-guide/DelegationGuidePage'
import { useEngineEnabled } from '../engine/useEngineEnabled'
import { useEngineOffer } from '../engine/useEngineOffer'
import { OpenCode2Row } from '../opencode-2/MoveToOpenCode2'

import { AutoUpdatesRow } from './AutoUpdatesRow'
import { AiSettingsPart as Part } from './AiSettingsPart'
import { nowStatus } from './model'

function Now({ teamId }: { teamId: string | undefined }) {
  const engineEnabled = useEngineEnabled()
  const offer = useEngineOffer()
  const links = useConnectAiLinks()
  const models = useMexericaAiModels(engineEnabled).data ?? []
  const [saving, setSaving] = useState(false)
  const { runtimeId, connections, engineRemoval } = usePiConnections(teamId)
  const pi = engineRemoval ? { runtimeId, connections, ai: models.length > 0 } : undefined
  const status = nowStatus({ engineEnabled, offer, links, cardName, pi })

  const turnOn = async () => {
    const [model] = models

    if (!teamId || !model) return
    setSaving(true)
    try {
      await window.api.engineConnect(teamId, {
        card: 'mexerica',
        label: cardName('mexerica'),
        model,
      })
      await offer.refetch()
    } catch (err) {
      toast.apiError(t('Could not turn on Mexerica AI'), err)
    } finally {
      setSaving(false)
    }
  }

  const text: Record<typeof status.kind, [string, string]> = {
    checking: [t('Loading…'), ''],
    mexerica: [
      t('Your Bots use Mexerica AI'),
      t('It comes with the app and your account. Nothing to install and no code to paste.'),
    ],
    included: [
      t('Mexerica AI comes with the app'),
      t('Turn it on and your Bots on this computer use it. Nothing to install.'),
    ],
    unavailable: [
      t('Mexerica AI is not answering right now'),
      t('It usually comes back by itself in a few minutes.'),
    ],
    own: [
      t('Your Bots use {name}', { name: status.kind === 'own' ? status.name : '' }),
      t('With your own account. That company charges for it, not Mexerica.'),
    ],
    choose: [
      t('Choose below how your Bots think'),
      t('Use a pay-per-use account or an AI plan you already have.'),
    ],
  }
  const [title, detail] = text[status.kind]

  return (
    <div role="status">
      <p className="text-[13px] font-medium text-main">{title}</p>
      {detail && <p className="mt-1 text-[12px] text-secondary">{detail}</p>}
      {status.kind === 'included' && (
        <Button
          size="sm"
          className="mt-3"
          disabled={saving || !teamId || models.length === 0}
          onClick={() => void turnOn()}
        >
          {saving ? t('Saving…') : t('Turn on Mexerica AI')}
        </Button>
      )}
      {status.kind === 'unavailable' && (
        <Button size="sm" variant="secondary" className="mt-3" onClick={() => void offer.refetch()}>
          {t('Try again')}
        </Button>
      )}
    </div>
  )
}

function OwnAccount({ teamId }: { teamId: string | undefined }) {
  const { data } = useEngineOffer()
  const connected = Boolean(
    data?.legacy?.length || data?.profiles.some((row) => row.primary && row.kind === 'card'),
  )
  const [open, setOpen] = useState(false)

  return (
    <div>
      <p className="text-[12px] text-secondary">
        {t(
          'You pay the AI service directly for what your Bots use. It is not a monthly plan. You need an access code from that service, called an API key.',
        )}
      </p>
      <p className="mt-1 text-[12px] text-secondary">
        {t(
          'Optional. If you are not sure, skip this: everything already works. Already pay for a plan like ChatGPT or Claude? Use the next part.',
        )}
      </p>
      {open || connected ? (
        <div className="mt-3">
          <ConnectAiSection teamId={teamId} bare showPlans={false} />
          {!connected && (
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setOpen(false)}>
              {t('Hide')}
            </Button>
          )}
        </div>
      ) : (
        <Button size="sm" variant="secondary" className="mt-3" onClick={() => setOpen(true)}>
          {t('Add a pay-per-use account')}
        </Button>
      )}
    </div>
  )
}

/** The guide's page opens only where the server announces it; an older server shows nothing. */
function useGuideOffered(teamId: string | undefined, userId: string | undefined) {
  const capabilities = useQuery(
    { ...bergaCapabilitiesQuery(teamId ?? '', userId ?? ''), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return capabilities.data?.delegationGuide === true
}

/** One screen for where the Bots' AI comes from: what works now, an own account, the programs here. */
export function AiForBotsSection({ teamId }: { teamId: string | undefined }) {
  const userId = useCurrentUser()?.id
  const guideOffered = useGuideOffered(teamId, userId)
  const [guideOpen, setGuideOpen] = useState(false)

  if (guideOpen && guideOffered && teamId && userId)
    return (
      <DelegationGuidePage teamId={teamId} userId={userId} onBack={() => setGuideOpen(false)} />
    )

  return (
    <div>
      <SectionHeader
        title={t('AI for Bots')}
        description={t(
          'What makes your Bots understand and answer. See what they use now and, if you want, change it.',
        )}
      />
      <div className="space-y-4">
        <Part step={t('Now')} title={t('What your Bots use')}>
          <Now teamId={teamId} />
        </Part>
        <Part step={t('Optional')} title={t('Use a pay-per-use AI account (API)')}>
          <OwnAccount teamId={teamId} />
        </Part>
        <Part step={t('Optional')} title={t('Use an AI plan you already have')}>
          <p className="mb-1 text-[12px] text-secondary">
            {t(
              'Already pay a monthly plan, like ChatGPT, Claude or Google? Its program on this computer lets your Bots use that plan, with no extra charge from Mexerica. These are the programs we found here.',
            )}
          </p>
          <PlanRuntimeCards teamId={teamId} />
          <OpenCode2Row />
          <AutoUpdatesRow />
        </Part>
        {teamId && userId && <EquivalentModelsSection teamId={teamId} userId={userId} />}
        {teamId && userId && (
          <AutoCompactionSection key={`${teamId}:${userId}`} teamId={teamId} userId={userId} />
        )}
        {guideOffered && (
          <Part title={t('Guide for choosing an AI')}>
            <p className="text-[12px] text-secondary">
              {t(
                'Say in plain words which AI Berga should pick for each kind of work, like a lower-cost one for quick research and the strongest one for important reviews.',
              )}
            </p>
            <Button
              size="sm"
              variant="secondary"
              className="mt-3"
              onClick={() => setGuideOpen(true)}
            >
              {t('Open the guide')}
            </Button>
          </Part>
        )}
      </div>
    </div>
  )
}
