// "Find people in email": the person picks a period, checks the list, and only then it is saved.
import { useEffect, useMemo, useRef, useState } from 'react'

import {
  MAX_PEOPLE,
  suggestPeople,
} from '../../../../../packages/personal-areas/src/people-from-mail'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { mailClient } from '../mail/client'
import { describeMailError, mailErrorCode } from '../mail/errors'
import { useMailAccounts, useMailState } from '../mail/queries'

import { failure } from './labels'
import { MailContactList } from './MailContactList'
import { readSentContacts } from './mailContacts'
import { createMailImport } from './saveMailContacts'

import type { PeopleScope, Person } from './contract'
import type { MailRow } from './MailContactList'
import type { SentContacts } from './mailContacts'

/** Someone written to only once is shown, but the person is the one to check them. */
const USUAL = 2
const number = (value: number) => value.toLocaleString(locale)

type Phase = 'period' | 'reading' | 'list' | 'saving' | 'done' | 'undoing'

export function PeopleFromMail({
  scope,
  people,
  offline,
  onClose,
}: {
  scope: PeopleScope
  people: readonly Person[]
  offline: boolean
  onClose: () => void
}) {
  const mail = useMailState(scope)
  const accounts = useMailAccounts(scope)
  const [phase, setPhase] = useState<Phase>('period')
  const [days, setDays] = useState('30')
  const [read, setRead] = useState(0)
  const [rows, setRows] = useState<MailRow[]>([])
  const [known, setKnown] = useState(0)
  const [result, setResult] = useState<SentContacts>()
  const [saved, setSaved] = useState(0)
  const [importer] = useState(() => createMailImport(scope))
  const reading = useRef<AbortController | undefined>(undefined)

  useEffect(() => () => reading.current?.abort(), [])
  const connected = mail.data?.active ? (accounts.data ?? []) : []
  const chosen = rows.filter((row) => row.chosen && (row.fill || row.name.trim()))
  const room = MAX_PEOPLE - people.length
  const full = chosen.filter((row) => !row.fill).length > room
  const busy = phase === 'saving' || phase === 'undoing'
  const periods = useMemo(
    () => [
      { value: '30', label: t('Last 30 days') },
      { value: '90', label: t('Last 90 days') },
    ],
    [],
  )

  async function search() {
    const controller = new AbortController()

    reading.current = controller
    setRead(0)
    setPhase('reading')
    try {
      const found = await readSentContacts(
        mailClient(scope),
        connected,
        {
          days: Number(days),
          search: mail.data?.mail.features?.includes('search') ?? false,
          signal: controller.signal,
        },
        setRead,
      )

      if (found.error && !found.contacts.length) throw found.error
      const { suggestions, known: already } = suggestPeople(found.contacts, people)

      setRows(
        suggestions.map((row) => ({
          ...row,
          fill: row.sure,
          chosen: row.sure || (row.sent >= USUAL && !row.maybe),
        })),
      )
      setKnown(already)
      setResult(found)
      setPhase('list')
    } catch (error) {
      if (controller.signal.aborted) return
      toast.error(t('Could not read your sent emails'), describeMailError(mailErrorCode(error)))
      setPhase('period')
    }
  }

  async function save() {
    setPhase('saving')
    try {
      await importer.save(
        chosen.map(({ address, name, fill, into }) => ({
          address,
          name,
          ...(fill && into ? { into } : {}),
        })),
        (address) => {
          setSaved((count) => count + 1)
          setRows((current) => current.filter((row) => row.address !== address))
        },
      )
      setPhase('done')
    } catch (error) {
      toast.error(t('Not saved'), failure(error))
      setPhase('list')
    }
  }

  async function undo() {
    setPhase('undoing')
    const kept = await importer.undo()

    if (kept) {
      setSaved(kept)
      setPhase('done')
      toast.info(
        t('Some people were kept'),
        t('They changed since then, or there was no connection.'),
      )

      return
    }
    toast.success(t('Undone'))
    onClose()
  }

  function stop() {
    reading.current?.abort()
    setPhase('period')
  }

  const footer = {
    period: (
      <>
        <Button variant="ghost" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button disabled={offline || !connected.length} onClick={() => void search()}>
          {t('Find people')}
        </Button>
      </>
    ),
    reading: (
      <Button variant="ghost" onClick={stop}>
        {t('Cancel')}
      </Button>
    ),
    list: (
      <>
        <Button variant="ghost" onClick={saved ? () => setPhase('done') : onClose}>
          {t('Cancel')}
        </Button>
        <Button disabled={offline || !chosen.length || full} onClick={() => void save()}>
          {t('Save selected ({count})', { count: number(chosen.length) })}
        </Button>
      </>
    ),
    saving: <Button disabled>{t('Saving…')}</Button>,
    undoing: <Button disabled>{t('Undoing…')}</Button>,
    done: (
      <>
        <Button variant="ghost" disabled={offline} onClick={() => void undo()}>
          {t('Undo')}
        </Button>
        <Button onClick={onClose}>{t('Done')}</Button>
      </>
    ),
  }[phase]

  return (
    <Modal
      open
      title={t('Find people in email')}
      width={640}
      onClose={() => {
        if (!busy) onClose()
      }}
      footer={<div className="flex items-center justify-end gap-2 px-5 py-3">{footer}</div>}
    >
      <div className="personal-area-vars flex flex-col gap-3 px-5 pb-4 text-[13px] text-secondary">
        {phase === 'period' && (
          <>
            <p>
              {t(
                'Looks at who you wrote to, never at what the emails say. Nothing is saved before you check the list.',
              )}
            </p>
            <p>{t('What you save stays private, and your Bots can use it in your own chats.')}</p>
            {mail.isPending || (mail.data?.active && accounts.isPending) ? (
              <p role="status">{t('Loading…')}</p>
            ) : connected.length ? (
              <AppSelect
                ariaLabel={t('Period')}
                triggerClassName="w-auto self-start"
                value={days}
                options={periods}
                onValueChange={setDays}
              />
            ) : (
              <p className="text-main">
                {t('Connect an account in Email first, then come back here.')}
              </p>
            )}
          </>
        )}
        {phase === 'reading' && (
          <p role="status">{t('Reading sent emails: {count}', { count: number(read) })}</p>
        )}
        {(phase === 'list' || phase === 'saving') && (
          <>
            <p>
              {rows.length
                ? t('Selected: people you wrote to at least twice.')
                : t('No one new in this period.')}
              {known > 0 && ` ${t('Already in People: {count}.', { count: number(known) })}`}
            </p>
            {result?.capped && (
              <p>{t('Only the 1,000 most recent emails of each account were read.')}</p>
            )}
            {Boolean(result?.failed.length) && (
              <p className="text-warning">
                {t('Could not read everything from: {accounts}', {
                  accounts: result?.failed.join(', ') ?? '',
                })}
              </p>
            )}
            {full && (
              <p role="status" className="text-warning">
                {t('There is room for {count} more in People. Uncheck some to save.', {
                  count: number(Math.max(0, room)),
                })}
              </p>
            )}
            {rows.length > 0 && (
              <MailContactList
                rows={rows}
                disabled={busy}
                onChange={(address, next) =>
                  setRows((current) =>
                    current.map((row) => (row.address === address ? { ...row, ...next } : row)),
                  )
                }
              />
            )}
          </>
        )}
        {(phase === 'done' || phase === 'undoing') && (
          <p role="status">{t('People saved: {count}', { count: number(saved) })}</p>
        )}
      </div>
    </Modal>
  )
}
