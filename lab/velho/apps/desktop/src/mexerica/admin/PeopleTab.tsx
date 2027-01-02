import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { Block, Loaded, Table } from './parts'
import { adminNumber, adminText, adminTime, adminUsd, planLabel, shortId } from './text'
import { useAdminPerson, useAdminUsage } from './use-admin'

/** One person's record, read only when the admin opens it: the one place an e-mail shows. */
function PersonRecord({ userId, onClose }: { userId: string; onClose: () => void }) {
  const person = useAdminPerson(userId)

  return (
    <div className="mt-4 rounded-lg border border-main p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[14px] font-semibold text-main">
          {adminText('record')} {shortId(userId)}
        </h3>
        <Button type="button" size="sm" variant="secondary" onClick={onClose}>
          {adminText('closeRecord')}
        </Button>
      </div>
      <Loaded query={person}>
        {(data) => (
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
            <dt className="text-tertiary">{adminText('name')}</dt>
            <dd className="text-main">{data.name || '—'}</dd>
            <dt className="text-tertiary">{adminText('email')}</dt>
            <dd className="text-main select-text">{data.email || '—'}</dd>
            <dt className="text-tertiary">{adminText('since')}</dt>
            <dd className="text-main">{adminTime(data.createdAt) || '—'}</dd>
            <dt className="text-tertiary">{adminText('teams')}</dt>
            <dd className="text-main">{data.teams.map((team) => team.name).join(', ') || '—'}</dd>
            <dt className="text-tertiary">{adminText('plan')}</dt>
            <dd className="text-main">{planLabel('none')}</dd>
          </dl>
        )}
      </Loaded>
    </div>
  )
}

/** Who used the most this month, by internal id and team; the record opens on purpose. */
export function PeopleTab({ month }: { month?: string }) {
  const usage = useAdminUsage(month)
  const [open, setOpen] = useState<string | null>(null)

  return (
    <Block title={adminText('topPeople')} hint={adminText('topHint')}>
      <Loaded query={usage}>
        {(data) =>
          data.topPeople.length === 0 ? (
            <p className="text-[12.5px] text-tertiary">{adminText('noUse')}</p>
          ) : (
            <Table
              head={[
                'ID',
                adminText('team'),
                adminText('requests'),
                adminText('estimatedCost'),
                adminText('minutes'),
                '',
              ]}
              rows={data.topPeople.map((row) => [
                <span key="id" title={row.userId} className="font-mono">
                  {shortId(row.userId)}
                </span>,
                row.teamName ?? adminText('noTeam'),
                adminNumber(row.aiRequests),
                adminUsd(row.aiCostUsd),
                adminNumber(row.transcriptionMinutes),
                <Button
                  key="open"
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setOpen(row.userId)}
                >
                  {adminText('openRecord')}
                </Button>,
              ])}
            />
          )
        }
      </Loaded>
      {open && <PersonRecord key={open} userId={open} onClose={() => setOpen(null)} />}
    </Block>
  )
}
