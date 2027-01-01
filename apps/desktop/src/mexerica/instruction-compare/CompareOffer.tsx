import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { openBotInterview } from '../bot-interview/open'

import { CompareDialog } from './CompareDialog'
import { useComparisonOffer, useInstructionCompareOffered } from './queries'

import { hasTwoVersions, MIN_COMPARE_CASES } from '../../../shared/mexerica/instruction-compare'

import type { ComparisonOffer } from '../../../shared/mexerica/instruction-compare'

/** Under the instructions, after Save: offers to compare the new text with the previous one. */
export function InstructionCompareOffer({
  teamId,
  sessionId,
  name,
  saved,
  saves,
  onRestored,
}: {
  teamId: string
  sessionId: string
  name: string
  /** The editor has just saved the instructions and holds no further edits. */
  saved: boolean
  saves: number
  onRestored?: (instructions: string) => void
}) {
  const offered = useInstructionCompareOffered(teamId)
  const offer = useComparisonOffer({ teamId, sessionId }, offered, saves)
  const [declinedAt, setDeclinedAt] = useState<number>()
  const [dismissed, setDismissed] = useState<string>()
  const [dialog, setDialog] = useState<{
    offer: ComparisonOffer
    initial?: ComparisonOffer['comparison']
  }>()
  const open = offer.data?.comparison
  const activeDialog =
    dialog ??
    (open && offer.data && open.id !== dismissed && declinedAt !== saves
      ? { offer: offer.data, initial: open }
      : undefined)

  const close = (activeId?: string) => {
    if (activeId) setDismissed(activeId)
    setDialog(undefined)
    void offer.refetch()
  }
  const done = () => {
    setDeclinedAt(saves)
    setDialog(undefined)
    void offer.refetch()
  }

  if (!offered || !offer.data) return null
  const data = offer.data
  const showCard = hasTwoVersions(data) && saved && declinedAt !== saves && !activeDialog
  const enough = data.cases.length >= MIN_COMPARE_CASES

  return (
    <>
      {showCard && (
        <div className="mt-4 rounded-xl bg-surface-sunken px-4 py-3.5">
          <h3 className="text-[14px] font-semibold text-main">
            {enough
              ? t('Want to see if the change helped?')
              : t('Want to compare the answers before and after?')}
          </h3>
          <p className="mt-0.5 text-secondary">
            {enough
              ? t(
                  '{name} answers 3 to 5 cases you already approved again, with the old and the new instructions. You pick the better answer without knowing which is which.',
                  { name },
                )
              : t('For that, {name} needs 3 cases approved in Interview. Approved so far: {n}.', {
                  name,
                  n: data.cases.length,
                })}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {enough ? (
              <Button type="button" size="sm" onClick={() => setDialog({ offer: data })}>
                {t('Compare before and after')}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => openBotInterview({ teamId, sessionId, name })}
              >
                {t('Interview {name}', { name })}
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={() => setDeclinedAt(saves)}>
              {t('Not now')}
            </Button>
          </div>
        </div>
      )}
      {activeDialog && (
        <CompareDialog
          key={activeDialog.initial?.id ?? `pick-${String(saves)}`}
          teamId={teamId}
          sessionId={sessionId}
          name={name}
          offer={activeDialog.offer}
          initial={activeDialog.initial}
          onClose={close}
          onDone={done}
          onRestored={onRestored}
        />
      )}
    </>
  )
}
