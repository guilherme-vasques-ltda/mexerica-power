import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'

import { appName } from '../../../shared/mexerica/support'

import { TICKET_STATUSES } from './contract'
import { Block, Loaded } from './parts'
import { adminText, adminTime, shortId } from './text'
import { moveTicket, useAdminTickets } from './use-admin'

import type { SupportTicket, TicketStatus } from './contract'
import type { AdminTextKey } from './text'

const STATUS_LABEL: Record<TicketStatus, AdminTextKey> = {
  new: 'ticketNew',
  in_review: 'ticketInReview',
  resolved: 'ticketResolved',
}

const PRE = 'max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-[12.5px] text-main'

function Ticket({ ticket }: { ticket: SupportTicket }) {
  const [busy, setBusy] = useState(false)
  const app = [appName(ticket.client ?? null), ticket.platform, ticket.runtime]
    .filter(Boolean)
    .join(' · ')

  const move = async (status: TicketStatus) => {
    setBusy(true)
    try {
      await moveTicket(ticket.id, status)
    } catch (err) {
      toast.apiError(adminText('ticketMoveFailed'), err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="rounded-lg border border-main px-3.5 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h4 className="text-[13.5px] font-semibold text-main">{ticket.title}</h4>
        <span className="text-[11.5px] text-tertiary">
          {adminText(ticket.kind === 'feature' ? 'ticketFeature' : 'ticketBug')} ·{' '}
          {adminText(ticket.origin === 'dev' ? 'ticketFromDev' : 'ticketFromBot')} ·{' '}
          {adminTime(ticket.sentAt)}
        </span>
      </div>
      <p className={`mt-1.5 ${PRE}`}>{ticket.description}</p>
      {ticket.steps && (
        <>
          <div className="mt-2 text-[11.5px] font-medium text-tertiary">
            {adminText('ticketSteps')}
          </div>
          <p className={PRE}>{ticket.steps}</p>
        </>
      )}
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
        <dt className="text-tertiary">{adminText('ticketApp')}</dt>
        <dd className="text-main">{app || '—'}</dd>
        <dt className="text-tertiary">{adminText('ticketPerson')}</dt>
        <dd className="font-mono text-main" title={ticket.userId}>
          {shortId(ticket.userId)}
        </dd>
        <dt className="text-tertiary">{adminText('ticketIssue')}</dt>
        <dd className="text-main">
          {ticket.issue ? (
            <a href={ticket.issue.url} target="_blank" rel="noreferrer" className="underline">
              {ticket.issue.identifier}
            </a>
          ) : (
            adminText('ticketNoIssue')
          )}
        </dd>
      </dl>
      <div role="radiogroup" className="mt-2.5 flex flex-wrap gap-1.5">
        {TICKET_STATUSES.map((status) => (
          <Button
            key={status}
            type="button"
            role="radio"
            aria-checked={ticket.status === status}
            size="sm"
            variant={ticket.status === status ? 'secondary' : 'ghost'}
            disabled={busy || ticket.status === status}
            onClick={() => void move(status)}
          >
            {adminText(STATUS_LABEL[status])}
          </Button>
        ))}
      </div>
    </li>
  )
}

/** The reports people sent from their chats, and the one change this panel makes: their state. */
export function TicketsTab() {
  const [status, setStatus] = useState<TicketStatus | undefined>()
  const tickets = useAdminTickets(status)

  return (
    <Block title={adminText('ticketsTitle')} hint={adminText('ticketsHint')}>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {([undefined, ...TICKET_STATUSES] as const).map((value) => (
          <Button
            key={value ?? 'all'}
            type="button"
            size="sm"
            variant={status === value ? 'secondary' : 'ghost'}
            onClick={() => setStatus(value)}
          >
            {adminText(value ? STATUS_LABEL[value] : 'ticketsAll')}
          </Button>
        ))}
      </div>
      <Loaded query={{ ...tickets, data: tickets.data?.pages.flatMap((page) => page.tickets) }}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-[12.5px] text-tertiary">{adminText('noTickets')}</p>
          ) : (
            <>
              <ul className="flex flex-col gap-2">
                {rows.map((ticket) => (
                  <Ticket key={ticket.id} ticket={ticket} />
                ))}
              </ul>
              {tickets.hasNextPage && (
                <div className="mt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={tickets.isFetchingNextPage}
                    onClick={() => void tickets.fetchNextPage()}
                  >
                    {adminText('loadMore')}
                  </Button>
                </div>
              )}
            </>
          )
        }
      </Loaded>
    </Block>
  )
}
