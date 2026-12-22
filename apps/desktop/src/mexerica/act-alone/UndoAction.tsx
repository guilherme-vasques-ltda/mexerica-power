import { Undo2 } from 'lucide-react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { useSaveAlone } from './queries'

import type { UndoState } from './queries'
import type { AloneKind } from './types'

/** An action at the end of a line of the chat or the history. */
export const LINE_ACTION =
  'flex flex-shrink-0 items-center gap-1 rounded text-[12px] font-medium text-tertiary underline-offset-2 outline-none hover:text-main hover:underline focus-visible:ring-1 focus-visible:ring-line-focus disabled:opacity-50'
const NOTICE = 'text-[12px] text-tertiary'

/** Offered where the person just undid something: the moment to ask first about that kind. */
function AskFirst({ teamId, kind }: { teamId: string; kind: AloneKind }) {
  const userId = useCurrentUser()?.id ?? ''
  const save = useSaveAlone(teamId, userId)

  if (save.isSuccess)
    return <span className={NOTICE}>{t('You will be asked first from now on')}</span>

  return (
    <>
      <button
        type="button"
        disabled={save.isPending}
        onClick={() => save.mutate({ kind, ask: true })}
        className={LINE_ACTION}
      >
        {t('Always ask first')}
      </button>
      {save.isError && <span className={NOTICE}>{t('Could not save. Try again.')}</span>}
    </>
  )
}

/** The undo of one action and how it ended, in words. */
export function UndoAction({
  teamId,
  kind,
  undo: { state, justUndone, run },
}: {
  teamId: string
  kind: AloneKind
  undo: { state: UndoState; justUndone: boolean; run: () => void }
}) {
  if (state === 'loading' || state === 'gone') return null
  if (state === 'undone')
    return (
      <>
        <span className={NOTICE}>{t('Undone')}</span>
        {justUndone && <AskFirst teamId={teamId} kind={kind} />}
      </>
    )
  if (state === 'changed')
    return <span className={NOTICE}>{t('It changed after that, so nothing was undone')}</span>

  return (
    <>
      <button type="button" disabled={state === 'busy'} onClick={run} className={LINE_ACTION}>
        <Undo2 className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
        {t('Undo')}
      </button>
      {state === 'failed' && <span className={NOTICE}>{t('Could not undo. Try again.')}</span>}
    </>
  )
}
