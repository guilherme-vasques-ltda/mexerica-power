// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Sparkles } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { useImproveDrafts } from '../../lib/query/improve-draft'

import { ImproveDraftForm } from './ImproveDraftForm'
import { ImproveDraftReview } from './ImproveDraftReview'

import type { ImproveDraftView, ImproveScope, ImproveStatus } from './contract'

function listStatusLabel(status: ImproveStatus) {
  if (status === 'pending') return t('Pending review|improveDraft')
  if (status === 'approved') return t('Approved|improveDraft')
  if (status === 'rejected') return t('Rejected|improveDraft')

  return t('Kept as is|improveDraft')
}

export function ImproveDraftAction(ids: Omit<ImproveScope, 'userId'>) {
  const userId = useCurrentUser()?.id

  return userId ? (
    <Action key={JSON.stringify([userId, ids.teamId, ids.sessionId])} {...ids} userId={userId} />
  ) : null
}

function Action(scope: ImproveScope) {
  const { drafts, create, decide } = useImproveDrafts(scope)

  if (!drafts) return null

  return <ImproveModal drafts={drafts} create={create} decide={decide} />
}

function ImproveModal({
  drafts,
  create,
  decide,
}: {
  drafts: ImproveDraftView[]
  create: ReturnType<typeof useImproveDrafts>['create']
  decide: ReturnType<typeof useImproveDrafts>['decide']
}) {
  const [open, setOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const busy = create.isPending || decide.isPending
  const selected = selectedId ? (drafts.find((item) => item.id === selectedId) ?? null) : null

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Sparkles className="size-3.5" />
        {t('Improve Bot or Skill|improveDraft')}
      </Button>
      {open && (
        <Modal
          open
          closeOnBackdrop={false}
          width={620}
          onClose={busy ? undefined : () => setOpen(false)}
          title={t('Improve Bot or Skill|improveDraft')}
          description={t(
            'Approving records your decision only; apply the approved text manually. Nothing is applied automatically.|improveDraft',
          )}
        >
          <fieldset disabled={busy} className="space-y-4 px-5 pb-5 pt-2 text-[13px] text-main">
            {selected ? (
              <ImproveDraftReview
                draft={selected}
                busy={busy}
                onBack={() => setSelectedId(null)}
                onDecide={(decision) =>
                  decide.mutate({
                    id: selected.id,
                    decision,
                    revision: selected.revision,
                    contentDigest: selected.contentDigest,
                  })
                }
              />
            ) : (
              <>
                <ImproveDraftForm
                  busy={busy}
                  onSubmit={(input) =>
                    create.mutate(input, {
                      onSuccess: (next) => {
                        if (next && typeof next === 'object' && !Array.isArray(next)) {
                          setSelectedId(next.id)
                        }
                      },
                    })
                  }
                />
                {drafts.length > 0 && (
                  <div className="space-y-1.5 border-t border-line-control pt-3">
                    <p className="text-[12px] font-medium text-secondary">
                      {t('Saved drafts for this conversation|improveDraft')}
                    </p>
                    <ul className="space-y-1.5">
                      {drafts.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedId(item.id)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-line-control px-3 py-2 text-left text-[12px] hover:bg-surface-muted"
                          >
                            <span className="min-w-0 truncate font-medium text-main">
                              {item.title}
                            </span>
                            <span className="shrink-0 text-secondary">
                              {listStatusLabel(item.status)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </fieldset>
        </Modal>
      )}
    </>
  )
}
