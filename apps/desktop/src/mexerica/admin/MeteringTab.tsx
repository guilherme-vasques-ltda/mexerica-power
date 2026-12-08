import { AppSelect } from '../../components/ui/select'

import { Block, Loaded, Stat, StatGrid, Table } from './parts'
import { serviceLabel, unitsLabel } from './metering-text'
import { adminNumber, adminText, adminUsd, shortId } from './text'
import { useAdminMetering } from './use-admin'

import type { CostRow, KeySource, MeteringReport } from './contract'
import type { ReactNode } from 'react'

const keyLabel = (key: KeySource) => adminText(key === 'own' ? 'keyOwn' : 'keyOurs')

function MonthPicker({
  data,
  onMonth,
}: {
  data: MeteringReport
  onMonth: (month: string) => void
}) {
  return (
    <div className="mb-6 flex items-center gap-3">
      <span className="text-[12.5px] text-secondary">{adminText('month_')}</span>
      <AppSelect
        size="sm"
        ariaLabel={adminText('month_')}
        value={data.month}
        onValueChange={onMonth}
        options={data.months.map((key) => ({ value: key, label: key }))}
      />
    </div>
  )
}

/** The usage record's month, with its month picker, or a line when nothing was metered. */
function MeteringMonth({
  month,
  onMonth,
  children,
}: {
  month?: string
  onMonth: (month: string) => void
  children: (data: MeteringReport) => ReactNode
}) {
  return (
    <Loaded query={useAdminMetering(month)}>
      {(data) => (
        <>
          <MonthPicker data={data} onMonth={onMonth} />
          {data.totals.events === 0 ? (
            <p className="text-[12.5px] text-tertiary">{adminText('noMetering')}</p>
          ) : (
            children(data)
          )}
        </>
      )}
    </Loaded>
  )
}

type MonthProps = { month?: string; onMonth: (month: string) => void }

/** Every metered use of the month, per service and key: counts and units, no cost. */
export function MeteringTab({ month, onMonth }: MonthProps) {
  return (
    <MeteringMonth month={month} onMonth={onMonth}>
      {(data) => (
        <Block title={adminText('tabMetering')} hint={adminText('meteringHint')}>
          <StatGrid>
            <Stat label={adminText('uses')} value={data.totals.events} />
            <Stat label={adminText('ownKeyUses')} value={data.totals.ownKeyEvents} />
          </StatGrid>
          <div className="mt-3">
            <Table
              head={[
                adminText('service'),
                adminText('key'),
                adminText('uses'),
                adminText('failed'),
                adminText('people'),
                adminText('units'),
              ]}
              rows={data.services.map((row) => [
                serviceLabel(row.service),
                keyLabel(row.keySource),
                adminNumber(row.events),
                adminNumber(row.failed),
                adminNumber(row.people),
                unitsLabel(row.units),
              ])}
            />
          </div>
        </Block>
      )}
    </MeteringMonth>
  )
}

function CostTable({ title, head, rows }: { title: string; head: string; rows: CostRow[] }) {
  if (rows.length === 0) return null

  return (
    <Block title={title}>
      <Table
        head={[head, adminText('uses'), adminText('estimatedCost')]}
        rows={rows.map((row) => [
          row.name || shortId(row.id),
          adminNumber(row.events),
          adminUsd(row.costUsd),
        ])}
      />
    </Block>
  )
}

/** What the month's metered use cost the server: per service, per day, and the top spenders. */
export function CostTab({ month, onMonth }: MonthProps) {
  return (
    <MeteringMonth month={month} onMonth={onMonth}>
      {(data) => (
        <>
          <Block title={adminText('costByService')} hint={adminText('costHint')}>
            <StatGrid>
              <Stat label={adminText('estimatedCost')} value={adminUsd(data.totals.costUsd)} />
            </StatGrid>
            {data.services.some((row) => row.unpriced > 0) && (
              <p className="mt-2 text-[12px] text-tertiary">{adminText('unpricedUses')}</p>
            )}
            <div className="mt-3">
              <Table
                head={[
                  adminText('service'),
                  adminText('key'),
                  adminText('uses'),
                  adminText('estimatedCost'),
                ]}
                rows={data.services.map((row) => [
                  serviceLabel(row.service),
                  keyLabel(row.keySource),
                  adminNumber(row.events),
                  adminUsd(row.costUsd),
                ])}
              />
            </div>
          </Block>
          <Block title={adminText('costByDay')}>
            <Table
              head={[adminText('day_'), adminText('uses'), adminText('estimatedCost')]}
              rows={data.days.map((row) => [
                row.day,
                adminNumber(row.events),
                adminUsd(row.costUsd),
              ])}
            />
          </Block>
          <CostTable title={adminText('topPayers')} head={adminText('person')} rows={data.payers} />
          <CostTable title={adminText('topTeams')} head={adminText('team')} rows={data.teams} />
          <CostTable title={adminText('topBots')} head={adminText('bot')} rows={data.bots} />
        </>
      )}
    </MeteringMonth>
  )
}
