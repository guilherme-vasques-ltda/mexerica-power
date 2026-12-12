import { useDeferredValue, useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { inputClasses } from '../../views/settings/styles'

import { ACCOUNT_SORTS } from './contract'
import { Block, Loaded, Table } from './parts'
import { accountCountry, adminNumber, adminText, adminTime, signInLabel } from './text'
import { useAdminAccounts } from './use-admin'

import type { AccountOrder, AccountSort } from './contract'

const SORT_LABEL: Record<AccountSort, () => string> = {
  created: () => adminText('sortCreated'),
  lastUse: () => adminText('sortLastUse'),
  email: () => adminText('sortEmail'),
  name: () => adminText('sortName'),
}

const ORDER_LABEL: Record<AccountOrder, () => string> = {
  desc: () => adminText('orderDesc'),
  asc: () => adminText('orderAsc'),
}

/** Every account of this server, for its admins: who, since when, how they sign in, from where. */
export function AccountsTab() {
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<AccountSort>('created')
  const [order, setOrder] = useState<AccountOrder>('desc')
  const q = useDeferredValue(search)
  const accounts = useAdminAccounts({ q, sort, order })
  const pages = accounts.data?.pages

  return (
    <Block title={adminText('accountsTitle')} hint={adminText('accountsHint')}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label={adminText('searchAccounts')}
          placeholder={adminText('searchAccounts')}
          className={`${inputClasses} max-w-[280px]`}
          maxLength={100}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <span className="text-[12.5px] text-secondary">{adminText('sortBy')}</span>
        <AppSelect
          size="sm"
          ariaLabel={adminText('sortBy')}
          value={sort}
          onValueChange={(value) => setSort(value as AccountSort)}
          options={ACCOUNT_SORTS.map((key) => ({ value: key, label: SORT_LABEL[key]() }))}
        />
        <AppSelect
          size="sm"
          ariaLabel={adminText('sortBy')}
          value={order}
          onValueChange={(value) => setOrder(value as AccountOrder)}
          options={(['desc', 'asc'] as const).map((key) => ({
            value: key,
            label: ORDER_LABEL[key](),
          }))}
        />
      </div>
      <Loaded query={{ ...accounts, data: pages }}>
        {(loaded) => {
          const rows = loaded.flatMap((page) => page.accounts)

          return rows.length === 0 ? (
            <p className="text-[12.5px] text-tertiary">{adminText('noAccounts')}</p>
          ) : (
            <>
              <p className="mb-2 text-[12px] text-tertiary">
                {adminNumber(loaded[0]?.total ?? rows.length)} {adminText('accountsShown')}
              </p>
              <Table
                head={[
                  adminText('email'),
                  adminText('name'),
                  adminText('colJoined'),
                  adminText('colSignIn'),
                  adminText('teams'),
                  adminText('colLastUse'),
                  adminText('colSignupCountry'),
                  adminText('colLastCountry'),
                ]}
                rows={rows.map((row) => [
                  <span key="email" className="select-text">
                    {row.email || '—'}
                  </span>,
                  row.name || '—',
                  adminTime(row.createdAt) || '—',
                  row.signInMethods.map((method) => signInLabel(method)).join(', ') || '—',
                  row.teams.map((team) => team.name).join(', ') || adminText('noTeam'),
                  adminTime(row.lastUseAt ?? '') || '—',
                  accountCountry(row.signupCountry),
                  accountCountry(row.lastCountry),
                ])}
              />
              {accounts.hasNextPage && (
                <div className="mt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={accounts.isFetchingNextPage}
                    onClick={() => void accounts.fetchNextPage()}
                  >
                    {adminText('loadMore')}
                  </Button>
                </div>
              )}
            </>
          )
        }}
      </Loaded>
    </Block>
  )
}
