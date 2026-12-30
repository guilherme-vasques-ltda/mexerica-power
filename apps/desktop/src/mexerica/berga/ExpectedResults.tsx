import { Input } from '@base-ui/react/input'
import { useId, useState, useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import {
  MAX_RESULT_LENGTH,
  MAX_RESULTS,
  editOutcomes,
  outcomesOf,
  parseOutcomes,
  readOutcomes,
  showOutcomes,
  subscribeOutcomes,
} from './outcomes-store'

import type { ExpectedResult, ResultScope } from './outcomes-store'
import type { BergaRequest } from './types'

const NO_SESSION = ''

function availableConversations(request: BergaRequest) {
  const choices = new Map<string, string>([[NO_SESSION, t('None')]])

  if (request.originSessionId) choices.set(request.originSessionId, t('Open origin conversation'))

  for (const step of request.steps)
    if (step.sessionId && !choices.has(step.sessionId))
      choices.set(step.sessionId, step.title || t('Open conversation'))

  return choices
}

function ResultEditor({
  initial,
  conversations,
  onSave,
  onCancel,
}: {
  initial: ExpectedResult | null
  conversations: Map<string, string>
  onSave: (row: Pick<ExpectedResult, 'title' | 'sessionId'>) => void
  onCancel: () => void
}) {
  const id = useId()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [sessionId, setSessionId] = useState(initial?.sessionId ?? NO_SESSION)
  const linked = conversations.has(sessionId) ? sessionId : NO_SESSION
  const cleanTitle = title.trim()

  return (
    <form
      className="mt-2 flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!cleanTitle) return
        onSave({ title: cleanTitle, sessionId: linked })
      }}
    >
      <label htmlFor={id} className="text-[12px] text-secondary">
        {t('Expected result')}
      </label>
      <Input
        id={id}
        className={`h-9 ${fieldClass}`}
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        maxLength={MAX_RESULT_LENGTH}
        autoFocus
        required
      />
      <label htmlFor={`${id}-source`} className="text-[12px] text-secondary">
        {t('Source')}
      </label>
      <AppSelect
        id={`${id}-source`}
        value={linked}
        onValueChange={setSessionId}
        options={Array.from(conversations, ([value, label]) => ({ value, label }))}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" disabled={!cleanTitle}>
          {t('Save')}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </form>
  )
}

export function ExpectedResults({
  scope,
  request,
  onOpenSession,
}: {
  scope: ResultScope
  request: BergaRequest
  onOpenSession: (id: string) => void
}) {
  const id = useId()
  const [draft, setEditing] = useState<ExpectedResult | null | undefined>()
  const raw = useSyncExternalStore(subscribeOutcomes, readOutcomes, () => null)
  const { visible, rows } = outcomesOf(parseOutcomes(raw), scope)
  const editing = draft && !rows.some((row) => row.id === draft.id) ? undefined : draft
  const conversations = availableConversations(request)

  function change(edit: (current: ExpectedResult[]) => ExpectedResult[]) {
    if (editOutcomes(scope, edit)) return true
    toast.error(t('Could not save'))

    return false
  }

  function save(fields: Pick<ExpectedResult, 'title' | 'sessionId'>) {
    if (
      change((current) =>
        editing
          ? current.map((item) =>
              item.id === editing.id
                ? {
                    ...item,
                    ...fields,
                    checked:
                      item.checked &&
                      item.title === fields.title &&
                      item.sessionId === fields.sessionId,
                  }
                : item,
            )
          : [...current, { ...fields, id: crypto.randomUUID(), checked: false }],
      )
    )
      setEditing(undefined)
  }

  return (
    <section aria-labelledby={id}>
      <div className="flex items-center justify-between gap-2">
        <h3 id={id} className="text-[13px] font-semibold text-primary">
          {t('Expected results')}
        </h3>
        <Switch
          label={t('Expected results')}
          checked={visible}
          disabled={editing !== undefined}
          onChange={(next) => {
            if (!showOutcomes(scope, next)) toast.error(t('Could not save'))
            else setEditing(undefined)
          }}
        />
      </div>
      {visible && (
        <>
          <p className="mt-1 text-[12px] text-secondary">
            {t('Your checklist on this device. Nothing is sent to Berga.')}
          </p>
          {rows.length > 0 && (
            <p className="mt-1 text-[12px] text-secondary" role="status">
              {t('{checked} of {total} checked', {
                checked: rows.filter((row) => row.checked).length,
                total: rows.length,
              })}
            </p>
          )}
          <ul className="mt-1">
            {rows.map((row) => (
              <li key={row.id} className="flex items-start gap-2 py-2">
                <Checkbox
                  aria-label={row.title}
                  className="mt-0.5"
                  checked={row.checked}
                  onCheckedChange={(checked) =>
                    change((current) =>
                      current.map((item) => (item.id === row.id ? { ...item, checked } : item)),
                    )
                  }
                />
                <div className="min-w-0 flex-1">
                  <p id={`${id}-${row.id}`} className="break-words text-[13px] text-primary">
                    {row.title}
                  </p>
                  {editing?.id === row.id ? (
                    <ResultEditor
                      initial={editing}
                      conversations={conversations}
                      onSave={save}
                      onCancel={() => setEditing(undefined)}
                    />
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {row.sessionId && conversations.has(row.sessionId) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onOpenSession(row.sessionId)}
                        >
                          {t('Open conversation')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-describedby={`${id}-${row.id}`}
                        disabled={editing !== undefined}
                        onClick={() => setEditing(row)}
                      >
                        {t('Edit')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-describedby={`${id}-${row.id}`}
                        onClick={() =>
                          change((current) => current.filter((item) => item.id !== row.id))
                        }
                      >
                        {t('Remove')}
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {editing === null && (
            <ResultEditor
              initial={null}
              conversations={conversations}
              onSave={save}
              onCancel={() => setEditing(undefined)}
            />
          )}
          {editing === undefined && rows.length < MAX_RESULTS && (
            <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
              {t('Add')}
            </Button>
          )}
        </>
      )}
    </section>
  )
}
