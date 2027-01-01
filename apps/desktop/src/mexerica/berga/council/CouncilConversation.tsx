import { Scale } from 'lucide-react'
import { useContext, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { locale, t } from '../../../i18n'
import { BergaScreenContext } from '../screen/context'
import { BergaMenuEntry } from '../screen/menuEntries'

import { CouncilCard } from './CouncilCard'
import { CouncilPreviewDialog } from './CouncilPreviewDialog'
import { CouncilSettings } from './CouncilSettings'
import { addCouncilPlan, askBergaInstead } from './composer'
import { CouncilReadFailed } from './CouncilReadFailed'
import { councilsInChat, emptyCouncilDraft } from './model'
import { useCouncilAvailable, useCouncilRequests, useCouncilSettings } from './queries'

import type { CouncilScope } from '../../../../shared/mexerica/council'

type ConversationCouncilProps = CouncilScope & { sessionId: string }

export function CouncilConversation({ teamId, userId, sessionId }: ConversationCouncilProps) {
  const scope = { teamId, userId }
  const available = useCouncilAvailable(scope)

  return available ? (
    <ConversationCouncil
      key={JSON.stringify([teamId, userId, sessionId])}
      {...scope}
      sessionId={sessionId}
    />
  ) : null
}

function ConversationCouncil({ teamId, userId, sessionId }: ConversationCouncilProps) {
  const scope = { teamId, userId }
  const inMenu = useContext(BergaScreenContext)
  const requests = useCouncilRequests(scope, sessionId)
  const settings = useCouncilSettings(scope)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(() => emptyCouncilDraft(sessionId, locale))
  const enabled = !settings.isError && settings.data?.enabled === true

  return (
    <section
      aria-label={t('Berga Council')}
      className={inMenu ? 'my-3 grid gap-3 empty:hidden' : 'my-3 grid gap-3'}
    >
      {inMenu && enabled && (
        <BergaMenuEntry
          id="advice"
          label={t('Ask for advice')}
          icon={<Scale aria-hidden className="size-3.5" />}
          onSelect={() => setOpen(true)}
        />
      )}
      {inMenu && settings.data && !settings.isError && (
        <CouncilSettings scope={scope} enabled={enabled} inMenu />
      )}
      <div className={inMenu ? 'hidden' : 'flex flex-wrap items-center gap-2'}>
        {!inMenu && enabled && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            <Scale aria-hidden className="size-4 shrink-0 text-link" />
            {t('Ask for advice')}
          </Button>
        )}
        {!enabled && settings.data && !settings.isError && (
          <p className="text-[12px] text-secondary">{t('Council is off.')}</p>
        )}
        {!inMenu && settings.data && !settings.isError && (
          <CouncilSettings scope={scope} enabled={enabled} />
        )}
      </div>
      {settings.isError && <CouncilReadFailed onRetry={() => void settings.refetch()} />}
      {requests.isError ? (
        <CouncilReadFailed onRetry={() => void requests.refetch()} />
      ) : requests.isPending ? (
        <p className="text-[12px] text-secondary" aria-busy>
          {t('Loading…')}
        </p>
      ) : (
        councilsInChat(
          requests.data.filter((entry) => entry.originSessionId === sessionId),
          requests.dataUpdatedAt,
        ).map((entry) => (
          <CouncilCard
            key={JSON.stringify([entry.id, entry.version])}
            {...scope}
            request={entry}
            onPreparePlan={addCouncilPlan}
          />
        ))
      )}
      {open && (
        <CouncilPreviewDialog
          scope={scope}
          draft={draft}
          onDraft={setDraft}
          onClose={() => setOpen(false)}
          onConfirmed={() => {
            setOpen(false)
            setDraft(emptyCouncilDraft(sessionId, locale))
          }}
          onSimpleAnswer={(approved) => {
            askBergaInstead(approved)
            setOpen(false)
          }}
        />
      )}
    </section>
  )
}
