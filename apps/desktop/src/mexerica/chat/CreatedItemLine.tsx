import { CircleCheck, CircleDashed, Undo2 } from 'lucide-react'
import { useContext, useState } from 'react'

import { ChatLinkMenuContext } from '../../components/agent/chatLinkMenuContext'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale, t } from '../../i18n'

import { changeText } from '../act-alone/labels'
import { useActionUndo } from '../act-alone/queries'
import { UndoAction } from '../act-alone/UndoAction'

import { confirmSave, undoSave } from './undo-save'

import type { Acted } from '../act-alone/acted'
import type { CreatedItem } from './created-item'
import type { UndoResult } from './undo-save'

function when(due: NonNullable<CreatedItem['due']>): string {
  const day = new Date(`${due.date}T12:00:00`)
  const date = Number.isFinite(day.getTime())
    ? new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(
        day,
      )
    : due.date

  return due.time ? `${date}, ${due.time}` : date
}

function sentence({ area, title, updated }: CreatedItem): string {
  if (area === 'people' && updated) return t('Contact updated: {name}', { name: title })
  if (area === 'notes' && updated) return t('Note updated: {title}', { title })
  if (area === 'people') return t('Contact added: {name}', { name: title })
  if (area === 'notes') return t('Note saved: {title}', { title })

  return t('Task created: {title}', { title })
}

const UNDO_NOTICE: Record<UndoResult, () => string> = {
  done: () => t('Undone'),
  changed: () => t('Changed since; open it to edit'),
  failed: () => t('Could not undo. Try again.'),
}

function suggestionSentence({ area, title, updated, proposal }: CreatedItem): string {
  const changes = proposal?.changes ?? []

  if (changes.length)
    return t('To change in {name}: {changes}', {
      name: title,
      changes: changes.map(changeText).join(' · '),
    })
  if (updated) return t('To update, with your OK: {name}', { name: title })
  if (area === 'people') return t('To add to People, with your OK: {name}', { name: title })

  return t('To save in Notes, with your OK: {title}', { title })
}

const CONFIRM_NOTICE: Record<UndoResult, () => string> = {
  done: () => t('Saved'),
  changed: () => t('Changed since; open it to edit'),
  failed: () => t('Could not save. Try again.'),
}

const LINK =
  'flex flex-shrink-0 items-center gap-1 text-[12px] font-medium underline-offset-2 hover:underline disabled:opacity-50'

/** A save waiting for the person's OK: nothing is written until they press the button. */
function SuggestionLine({ item }: { item: CreatedItem }) {
  const userId = useCurrentUser()?.id ?? ''
  const [state, setState] = useState<UndoResult | 'busy' | null>(null)
  const replaces = Boolean(item.proposal?.changes?.length)

  return (
    <div
      className="flex min-w-0 max-w-full items-center gap-1.5 text-[12.5px] text-secondary"
      role="status"
    >
      <CircleDashed className="h-3.5 w-3.5 flex-shrink-0 text-tertiary" strokeWidth={2} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{suggestionSentence(item)}</span>
      {userId && (state === null || state === 'busy' || state === 'failed') && (
        <button
          type="button"
          disabled={state === 'busy'}
          onClick={() => {
            setState('busy')
            void confirmSave(item, userId).then(setState)
          }}
          className={`${LINK} text-main hover:text-main`}
        >
          {replaces ? t('Replace') : t('Save')}
        </button>
      )}
      {state && state !== 'busy' && (
        <span className="flex-shrink-0 text-[12px] text-tertiary">{CONFIRM_NOTICE[state]()}</span>
      )}
    </div>
  )
}

/** One line for an item a Bot or Berga saved in the person's own area, and one for what waits for their OK. */
export function CreatedItemLine({ item }: { item: CreatedItem }) {
  if (item.pending) return <SuggestionLine item={item} />

  return (
    <>
      {item.acted ? <ActedItemLine item={item} acted={item.acted} /> : <SavedLine item={item} />}
      {item.proposal && <SuggestionLine item={item} />}
    </>
  )
}

/** The same line where the server keeps the action: its undo is still there after a reload. */
function ActedItemLine({ item, acted }: { item: CreatedItem; acted: Acted }) {
  const links = useContext(ChatLinkMenuContext)
  const kind = item.area === 'people' ? 'person' : 'note'
  const undo = useActionUndo({ ...acted, kind })
  const { open, changes } = item

  return (
    <div
      className="flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-secondary"
      role="status"
    >
      <CircleCheck
        aria-hidden
        className="h-3.5 w-3.5 flex-shrink-0 text-status-success"
        strokeWidth={2}
      />
      <span
        className={`min-w-0 [overflow-wrap:anywhere]${undo.state === 'undone' ? ' line-through' : ''}`}
      >
        {sentence(item)}
        {changes && <span className="text-tertiary"> · {changes.map(changeText).join(' · ')}</span>}
      </span>
      {open && links && (
        <button
          type="button"
          onClick={() => links.open(open, false)}
          className="flex-shrink-0 text-[12px] font-medium text-tertiary underline-offset-2 hover:text-main hover:underline"
        >
          {t('Open')}
        </button>
      )}
      <UndoAction teamId={acted.teamId} kind={kind} undo={undo} />
    </div>
  )
}

/** One line for an item a Bot or Berga saved in the person's own area, with a way to open or undo it. */
function SavedLine({ item }: { item: CreatedItem }) {
  const links = useContext(ChatLinkMenuContext)
  const userId = useCurrentUser()?.id ?? ''
  const [undo, setUndo] = useState<UndoResult | 'busy' | null>(null)
  const { open } = item
  const undone = undo === 'done'

  return (
    <div
      className="flex min-w-0 max-w-full items-center gap-1.5 text-[12.5px] text-secondary"
      role="status"
    >
      <CircleCheck className="h-3.5 w-3.5 flex-shrink-0 text-status-success" strokeWidth={2} />
      <span className={`min-w-0 truncate${undone ? ' line-through' : ''}`}>
        {sentence(item)}
        {item.due && <span className="text-tertiary"> · {when(item.due)}</span>}
      </span>
      {open && links && (
        <button
          type="button"
          onClick={() => links.open(open, false)}
          className="flex-shrink-0 text-[12px] font-medium text-tertiary underline-offset-2 hover:text-main hover:underline"
        >
          {t('Open')}
        </button>
      )}
      {item.undo && userId && (undo === null || undo === 'busy' || undo === 'failed') && (
        <button
          type="button"
          disabled={undo === 'busy'}
          onClick={() => {
            setUndo('busy')
            void undoSave(item, userId).then(setUndo)
          }}
          className="flex flex-shrink-0 items-center gap-1 text-[12px] font-medium text-tertiary underline-offset-2 hover:text-main hover:underline disabled:opacity-50"
        >
          <Undo2 className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
          {t('Undo')}
        </button>
      )}
      {undo && undo !== 'busy' && (
        <span className="flex-shrink-0 text-[12px] text-tertiary">{UNDO_NOTICE[undo]()}</span>
      )}
    </div>
  )
}
