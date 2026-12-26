import { useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout'

import { CaseList } from './CaseList'
import { InterviewDetail } from './InterviewDetail'
import { NewCase } from './NewCase'
import { useBotInterview } from './useBotInterview'

import type { CaseDraft, Picked } from './CaseList'
import type { CaseText } from './NewCase'
import type { BotInterviewRequest } from './open'
import type { BotInterviewActions } from './useBotInterview'
import type { Interview, InterviewCase } from '../../../shared/mexerica/bot-interview'

const BLANK: CaseText = { prompt: '', watch: '' }

function Cases({ actions, items }: { actions: BotInterviewActions; items: Interview[] }) {
  const { suggest, start, adjust, accept } = actions
  // What the person writes lives here: it outlives a look at another case and an answer that arrives.
  const [drafts, setDrafts] = useState<CaseDraft[]>([])
  const [blank, setBlank] = useState(BLANK)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [choice, setChoice] = useState<Picked>()
  const [started, setStarted] = useState<string>()
  const moves = useRef(0)
  const picked = choice ?? (items[0] ? { id: items[0].id } : 'new')
  const shown =
    picked !== 'new' && 'id' in picked ? items.find(({ id }) => id === picked.id) : undefined
  const draft =
    picked !== 'new' && 'draft' in picked
      ? drafts.find(({ key }) => key === picked.draft)
      : undefined
  const busy = start.isPending || items.some(({ status }) => status === 'running')
  // The new text belongs to the case on screen.
  const locked = adjust.isPending || accept.isPending

  function pick(next: Picked) {
    moves.current++
    adjust.reset()
    setStarted(undefined)
    setChoice(next)
  }

  function write(text: CaseText) {
    moves.current++
    if (draft)
      setDrafts((all) =>
        all.map((one) => (one.key === draft.key ? { ...one, ...text, edited: true } : one)),
      )
    else {
      setChoice('new')
      setBlank(text)
    }
  }

  function run(tried: InterviewCase, written?: CaseText) {
    const move = ++moves.current

    start.mutate(tried, {
      onSuccess: ({ id }) => {
        // A text changed since is another one, and stays.
        setDrafts((all) => all.filter((one) => one !== written))
        setBlank((now) => (now === written ? BLANK : now))
        if (moves.current !== move) return
        setStarted(id)
        setChoice({ id })
      },
    })
  }

  function askForCases() {
    const move = moves.current

    suggest.mutate(undefined, {
      onSuccess: (cases) => {
        const fresh = cases.map((one) => ({ ...one, key: crypto.randomUUID(), edited: false }))

        setDrafts((all) => [...fresh, ...all.filter(({ edited }) => edited)])
        if (fresh[0] && moves.current === move) pick({ draft: fresh[0].key })
      },
    })
  }

  return (
    <div className="flex min-h-[320px] gap-5 pt-px">
      <CaseList
        drafts={drafts}
        items={items}
        picked={picked}
        locked={locked}
        onPick={pick}
        suggesting={suggest.isPending}
        onSuggest={askForCases}
      />
      <section aria-label={t('Case')} className="min-w-0 flex-1">
        {shown ? (
          <InterviewDetail
            key={shown.id}
            item={shown}
            busy={busy}
            started={shown.id === started}
            note={notes[shown.id]}
            onNote={(note) => {
              moves.current++
              setNotes(({ [shown.id]: _, ...others }) =>
                note === undefined ? others : { ...others, [shown.id]: note },
              )
            }}
            actions={actions}
            onRunAgain={run}
          />
        ) : (
          <NewCase
            key={draft?.key ?? 'new'}
            title={draft?.title}
            text={draft ?? blank}
            onText={write}
            busy={busy}
            starting={start.isPending}
            onStart={(tried) => run(tried, draft ?? blank)}
          />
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
