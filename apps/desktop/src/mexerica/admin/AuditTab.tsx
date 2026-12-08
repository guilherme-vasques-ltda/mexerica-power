import { Button } from '../../components/ui/button'

import { Block, Loaded, Table } from './parts'
import { adminText, adminTime, shortId } from './text'
import { useAdminAudit } from './use-admin'

/** Every admin route opened, newest first. */
export function AuditTab() {
  const audit = useAdminAudit()

  return (
    <Block title={adminText('auditTitle')} hint={adminText('auditHint')}>
      <Loaded query={{ ...audit, data: audit.data?.pages.flat() }}>
        {(entries) =>
          entries.length === 0 ? (
            <p className="text-[12.5px] text-tertiary">{adminText('noAudit')}</p>
          ) : (
            <>
              <Table
                head={[
                  adminText('when'),
                  adminText('admin'),
                  adminText('route'),
                  adminText('status'),
                ]}
                rows={entries.map((entry) => [
                  adminTime(entry.at),
                  <span key="admin" title={entry.adminUserId} className="font-mono">
                    {shortId(entry.adminUserId)}
                  </span>,
                  <span key="route" className="font-mono">
                    {entry.method} {entry.path}
                  </span>,
                  String(entry.status),
                ])}
              />
              {audit.hasNextPage && (
                <div className="mt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={audit.isFetchingNextPage}
                    onClick={() => void audit.fetchNextPage()}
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
