import { Scale } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { locale, t } from '../../../i18n'

import { CouncilDisclosure } from './CouncilDetails'
import { CouncilPreviewDialog } from './CouncilPreviewDialog'
import { askBergaInstead } from './composer'
import { useCouncilOffer, useCouncilWrite } from './queries'

import type { CouncilQuestionRow } from './model'
import type {
  CouncilDraft,
  CouncilPreview,
  CouncilRequest,
  CouncilScope,
} from '../../../../shared/mexerica/council'

function CouncilInvitation({
  scope,
  sessionId,
  questionId,
  revision,
  onOpen,
  onOpenSession,
}: {
  scope: CouncilScope
  sessionId: string
  questionId: string
  revision: number
  onOpen: (id: string) => void
  onOpenSession: (id: string) => void
}) {
  const query = useCouncilOffer(scope, sessionId, questionId, revision)
  const prepare = useCouncilWrite<CouncilPreview>(scope)
  const dismiss = useCouncilWrite<{ dismissed: true }>(scope)
  const [preview, setPreview] = useState<CouncilPreview>()
  const [draft, setDraft] = useState<CouncilDraft>()
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(false)
  const offer = query.isError || query.data?.invite.revision !== revision ? undefined : query.data
  const requestId = offer?.requestId

  if ((!offer || hidden) && !open) return null

  function close() {
    setOpen(false)
  }

  return (
    <>
      {offer && !hidden && (
        <section aria-label={t('Berga Council')} className="mt-6 grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {requestId ? (
              <Button size="sm" variant="secondary" onClick={() => onOpen(requestId)}>
                {t('View progress')}
              </Button>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={prepare.isPending || dismiss.isPending}
                  onClick={() => {
                    if (preview && draft) {
                      setOpen(true)

                      return
                    }
                    prepare.mutate(
                      { action: 'prepareOffer', invite: offer.invite, locale },
                      {
                        onSuccess: (answer) => {
                          setDraft(answer.draft)
                          setPreview(answer)
                          setOpen(true)
                        },
                      },
                    )
                  }}
                >
                  <Scale aria-hidden className="size-4 shrink-0 text-link" />
                  {prepare.isPending ? t('Loading…') : t('Ask for advice')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={prepare.isPending || dismiss.isPending}
                  onClick={() =>
                    dismiss.mutate(
                      { action: 'dismissOffer', invite: offer.invite },
                      {
                        onSuccess: () => setHidden(true),
                      },
                    )
                  }
                >
                  {t('Dismiss invitation')}
                </Button>
              </>
            )}
          </div>
          <CouncilDisclosure label={t('Why did this appear?')}>
            <p className="text-secondary">{t('Each option carries a different risk.')}</p>
          </CouncilDisclosure>
        </section>
      )}
      {open && draft && (
        <CouncilPreviewDialog
          scope={scope}
          draft={draft}
          initialPreview={
            preview && JSON.stringify(draft) === JSON.stringify(preview.draft) ? preview : undefined
          }
          onDraft={setDraft}
          onClose={close}
          onConfirmed={(result: CouncilRequest) => {
            close()
            onOpen(result.id)
          }}
          onSimpleAnswer={(approved) => {
            close()
            askBergaInstead(approved)
            onOpenSession(approved.originSessionId)
          }}
        />
      )}
    </>
  )
}

/** The Director's invitation for the question a Tower item is waiting on, when it has one. */
export function CouncilItemInvitation({
  question,
  ...common
}: {
  scope: CouncilScope
  sessionId: string
  question?: CouncilQuestionRow
  onOpen: (id: string) => void
  onOpenSession: (id: string) => void
}) {
  if (question?.revision === undefined) return null

  return (
    <CouncilInvitation
      key={JSON.stringify([common.sessionId, question.id, question.revision])}
      {...common}
      questionId={question.id}
      revision={question.revision}
    />
  )
}
