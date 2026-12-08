import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'

import { FINOPS_RANGES } from './contract'
import { Block, Loaded, Stat, StatGrid, Table } from './parts'
import { adminNumber, adminText, adminUsd, planLabel } from './text'
import { useAdminFinops, useAdminUsage } from './use-admin'

import type { FinopsRange } from './contract'

const RANGE_LABEL: Record<FinopsRange, () => string> = {
  '7d': () => adminText('range7d'),
  '30d': () => adminText('range30d'),
  'last-month': () => adminText('rangeLastMonth'),
}

/** What Mexerica's own services and the Bots' models cost, by month and by period. */
export function UsageTab({ month, onMonth }: { month?: string; onMonth: (month: string) => void }) {
  const usage = useAdminUsage(month)
  const [range, setRange] = useState<FinopsRange>('30d')
  const finops = useAdminFinops(range)

  return (
    <>
      <Loaded query={usage}>
        {(data) => (
          <>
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
            <Block title={adminText('mexericaAi')} hint={adminText('costNote')}>
              <StatGrid>
                <Stat
                  label={adminText('requests')}
                  value={data.ai.requests}
                  hint={`${adminText('failed')}: ${adminNumber(data.ai.failed)}`}
                />
                <Stat label={adminText('tokensIn')} value={data.ai.promptTokens} />
                <Stat label={adminText('tokensOut')} value={data.ai.completionTokens} />
                <Stat
                  label={adminText('estimatedCost')}
                  value={adminUsd(data.ai.costUsd)}
                  hint={`${adminText('people')}: ${adminNumber(data.ai.people)}`}
                />
              </StatGrid>
              {data.ai.byPlan.length > 0 && (
                <div className="mt-3">
                  <Table
                    head={[adminText('plan'), adminText('requests'), adminText('estimatedCost')]}
                    rows={data.ai.byPlan.map((row) => [
                      planLabel(row.plan),
                      adminNumber(row.requests),
                      adminUsd(row.costUsd),
                    ])}
                  />
                </div>
              )}
            </Block>
            <Block title={adminText('transcription')}>
              <StatGrid>
                <Stat label={adminText('minutes')} value={data.transcription.minutes} />
                <Stat label={adminText('chars')} value={data.transcription.chars} />
                <Stat label={adminText('people')} value={data.transcription.people} />
              </StatGrid>
            </Block>
          </>
        )}
      </Loaded>
      <Block title={adminText('models')} hint={adminText('costNote')}>
        <div className="mb-3 flex items-center gap-3">
          <span className="text-[12.5px] text-secondary">{adminText('range')}</span>
          <AppSelect
            size="sm"
            ariaLabel={adminText('range')}
            value={range}
            onValueChange={(value) => setRange(value as FinopsRange)}
            options={FINOPS_RANGES.map((key) => ({ value: key, label: RANGE_LABEL[key]() }))}
          />
        </div>
        <Loaded query={finops}>
          {(data) => (
            <>
              <StatGrid>
                <Stat label={adminText('tokens')} value={data.totals.totalTokens} />
                <Stat label={adminText('estimatedCost')} value={adminUsd(data.totals.costUsd)} />
              </StatGrid>
              {data.totals.hasUnpricedModel && (
                <p className="mt-2 text-[12px] text-tertiary">{adminText('unpriced')}</p>
              )}
              {data.providers.length > 0 && (
                <div className="mt-3">
                  <Table
                    head={[adminText('provider'), adminText('tokens'), adminText('estimatedCost')]}
                    rows={data.providers.map((row) => [
                      row.provider,
                      adminNumber(row.totalTokens),
                      adminUsd(row.costUsd),
                    ])}
                  />
                </div>
              )}
              {data.teams.length > 0 && (
                <div className="mt-3">
                  <Table
                    head={[
                      adminText('team'),
                      adminText('people'),
                      adminText('tokens'),
                      adminText('estimatedCost'),
                    ]}
                    rows={data.teams
                      .slice(0, 20)
                      .map((row) => [
                        row.name || adminText('noTeam'),
                        adminNumber(row.userCount),
                        adminNumber(row.totalTokens),
                        adminUsd(row.costUsd),
                      ])}
                  />
                </div>
              )}
            </>
          )}
        </Loaded>
      </Block>
    </>
  )
}
