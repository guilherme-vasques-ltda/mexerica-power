import { History, Trash2 } from 'lucide-react'
import { useContext, useState } from 'react'

import { ChatLinkMenuContext } from '../../components/agent/chatLinkMenuContext'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { openInApp } from '../../app/workspace/openInApp'
import { locale, t } from '../../i18n'

import { MAX_HISTORY_TEXT, conversationHref, historyLine, withLine } from './history'

import type { Person, PersonLogEntry } from './contract'

const dayFormat = () =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })

/** A contact's dated history, newest first: what was learned, when, and from which chat. */
export function PersonHistory({
  person,
  teamId,
  writable,
  busy,
  onChange,
}: {
  person: Person
  teamId: string
  writable: boolean
  busy: boolean
  onChange: (log: PersonLogEntry[]) => Promise<boolean>
}) {
  const links = useContext(ChatLinkMenuContext)
  const [text, setText] = useState('')
  const log = person.log ?? []
  const newest = log.toReversed()
  const open = (href: string) => (links ? links.open(href, false) : openInApp(href))

  async function add() {
    const value = text.trim()

    if (!value || busy || !writable) return
    if (await onChange(withLine(log, historyLine(value)))) setText('')
  }

  return (
    <section aria-label={t('History')}>
      <h3>
        <History className="size-4" aria-hidden />
        {t('History')}
      </h3>
      {writable && (
        <form
          className="mb-3 flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void add()
          }}
        >
          <InputGroup className="flex h-8 flex-1 items-center rounded-md border border-main bg-surface px-2.5">
            <InputGroupInput
              className="text-[12.5px]"
              aria-label={t('Add to the history')}
              placeholder={t('Add to the history…')}
              maxLength={MAX_HISTORY_TEXT}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </InputGroup>
          <Button size="sm" type="submit" disabled={!text.trim() || busy}>
            {t('Add')}
          </Button>
        </form>
      )}
      {newest.length === 0 ? (
        <p className="text-[12.5px] text-tertiary">{t('Nothing in the history yet')}</p>
      ) : (
        <ol className="flex flex-col gap-4 border-s-2 border-main ps-3.5">
          {newest.map((line) => (
            <li key={line.id} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] leading-relaxed [overflow-wrap:anywhere]">{line.text}</p>
                <p className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-tertiary">
                  <time dateTime={line.at}>{dayFormat().format(new Date(line.at))}</time>
                  {line.sessionId && (
                    <>
                      <span aria-hidden>·</span>
                      <a
                        className="rounded-sm text-link underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
                        href={conversationHref(teamId, line.sessionId)}
                        onClick={(event) => {
                          event.preventDefault()
                          open(conversationHref(teamId, line.sessionId!))
                        }}
                      >
                        {t('Open conversation')}
                      </a>
                    </>
                  )}
                </p>
              </div>
              {writable && (
                <IconButton
                  label={t('Remove this line')}
                  icon={<Trash2 aria-hidden />}
                  disabled={busy}
                  onClick={() => void onChange(log.filter(({ id }) => id !== line.id))}
                />
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
