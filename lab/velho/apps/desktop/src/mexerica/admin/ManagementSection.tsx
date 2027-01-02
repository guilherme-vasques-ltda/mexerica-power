import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { HeaderEdge } from '../../components/ui/header-edge'
import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'

import { AccountsTab } from './AccountsTab'
import { AuditTab } from './AuditTab'
import { CostTab, MeteringTab } from './MeteringTab'
import { OverviewTab } from './OverviewTab'
import { PeopleTab } from './PeopleTab'
import { StorageTab } from './StorageTab'
import { adminText } from './text'
import { TicketsTab } from './TicketsTab'
import { UsageTab } from './UsageTab'
import { useAdminAccess } from './use-admin'
import { useStorageTab } from './use-storage-tab'

const TABS = [
  'overview',
  'usage',
  'metering',
  'cost',
  'people',
  'accounts',
  'tickets',
  'audit',
  'storage',
] as const

type Tab = (typeof TABS)[number]

const TAB_LABEL: Record<Tab, () => string> = {
  overview: () => adminText('tabOverview'),
  usage: () => adminText('tabUsage'),
  metering: () => adminText('tabMetering'),
  cost: () => adminText('tabCost'),
  people: () => adminText('tabPeople'),
  accounts: () => adminText('tabAccounts'),
  tickets: () => adminText('tabTickets'),
  audit: () => adminText('tabAudit'),
  storage: () => t('Storage'),
}

/** The server admins' management panel, in Settings; nothing renders for anyone else. */
export function ManagementSection() {
  const isAdmin = useAdminAccess()
  const hasStorage = useStorageTab()
  const [tab, setTab] = useState<Tab>('overview')
  const [month, setMonth] = useState<string>()

  if (!isAdmin) return null

  return (
    <HeaderEdge className="flex-1 overflow-y-auto scrollbar-thin">
      <div className="mx-auto max-w-[960px] px-8 py-10">
        <SectionHeader title={adminText('title')} description={adminText('description')} />
        <div role="tablist" className="mb-2 flex flex-wrap gap-1.5">
          {TABS.filter((key) => key !== 'storage' || hasStorage).map((key) => (
            <Button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              size="sm"
              variant={tab === key ? 'secondary' : 'ghost'}
              onClick={() => setTab(key)}
            >
              {TAB_LABEL[key]()}
            </Button>
          ))}
        </div>
        <p className="mb-6 text-[12px] text-tertiary">{adminText('timezone')}</p>
        {tab === 'overview' && <OverviewTab />}
        {tab === 'usage' && <UsageTab month={month} onMonth={setMonth} />}
        {tab === 'metering' && <MeteringTab month={month} onMonth={setMonth} />}
        {tab === 'cost' && <CostTab month={month} onMonth={setMonth} />}
        {tab === 'people' && <PeopleTab month={month} />}
        {tab === 'accounts' && <AccountsTab />}
        {tab === 'tickets' && <TicketsTab />}
        {tab === 'audit' && <AuditTab />}
        {tab === 'storage' && <StorageTab />}
      </div>
    </HeaderEdge>
  )
}
