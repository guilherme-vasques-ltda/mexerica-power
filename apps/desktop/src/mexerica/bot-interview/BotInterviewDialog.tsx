import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout'

import { CaseList } from './CaseList'
import { InterviewDetail } from './InterviewDetail'
import { NewCase } from './NewCase'
import { useBotInterview } from './useBotInterview'

import type { Picked } from './CaseList'
import type { BotInterviewRequest } from './open'
import type { BotInterviewActions } from './useBotInterview'
import type { Interview, InterviewCase } from '../../../shared/mexerica/bot-interview'

function Cases({ actions, items }: { actions: BotInterviewActions; items: Interview[] }) {
  const { suggest, start, adjust, accept } = actions
  const [drafts, setDrafts] = useState<InterviewCase[]>([])
  const [choice, setChoice] = useState<Picked>()
  const picked = choice ?? (items[0] ? { id: items[0].id } : 'new')
  const shown =
    picked !== 'new' && 'id' in picked ? items.find(({ id }) => id === picked.id) : undefined
  const draft = picked !== 'new' && 'draft' in picked ? picked.draft : undefined
  const busy = start.isPending || items.some(({ status }) => status === 'running')

  function pick(next: Picked) {
    // The new text belongs to the case on screen.
    if (adjust.isPending || accept.isPending) return
    adjust.reset()
    setChoice(next)
  }

  const run = (tried: InterviewCase) =>
    start.mutate(tried, {
      onSuccess: ({ id }) => {
        setDrafts((all) => all.filter((one) => one !== draft))
        setChoice({ id })
      },
    })

  return (
    <div className="flex min-h-[320px] gap-5 pt-px">
      <CaseList
        drafts={drafts}
        items={items}
        picked={picked}
        onPick={pick}
        suggesting={suggest.isPending}
        onSuggest={() =>
          suggest.mutate(undefined, {
            onSuccess: (cases) => {
              setDrafts(cases)
              if (cases[0]) pick({ draft: cases[0] })
            },
          })
        }
      />
      <section aria-label={t('Case')} className="min-w-0 flex-1">
        {shown ? (
          <InterviewDetail
            key={shown.id}
            item={shown}
            busy={busy}
            actions={actions}
            onRunAgain={run}
          />
        ) : (
          <NewCase key={draft?.prompt ?? 'new'} draft={draft} busy={busy} onStart={run} />
        )}
      </section>
    </div>
  )
}

/** Sample cases for a Bot before it is trusted with real ones; it answers them without any tool. */
export function BotInterviewDialog({
  teamId,
  sessionId,
  name,
  onClose,
}: BotInterviewRequest & { onClose: () => void }) {
  const actions = useBotInterview({ teamId, sessionId })
  const { data, isPending, isError, refetch } = actions.list

  return (
    <Modal
      open
      title={t('Interview {name}', { name })}
      description={t(
        'See how it answers before it works for real. Here it has no tools: it sends, reads and changes nothing.',
      )}
      width={760}
      closeOnBackdrop={false}
      onClose={onClose}
      footer={
        <ModalFooter status={data?.supported ? t('Each test uses this Bot’s own AI.') : undefined}>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            {t('Close')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        {isPending && <p role="status">{t('Loading…')}</p>}
        {isError && !data && (
          <LoadFailed message={t('Could not load the interview')} onRetry={() => void refetch()} />
        )}
        {data && !data.supported && (
          <ModalEmpty title={t('This Bot’s AI cannot be interviewed yet')}>
            {t(
              'For now, the interview works with Bots that use Claude Code or an AI connected with a key in Mexerica.',
            )}
          </ModalEmpty>
        )}
        {data?.supported && <Cases actions={actions} items={data.items} />}
      </ModalBody>
    </Modal>
  )
}
