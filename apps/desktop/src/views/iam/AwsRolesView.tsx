import clsx from 'clsx'
import { useEffect } from 'react'

import { Table } from '../../components/Table'
import { t } from '../../i18n'
import { useTeamMembers } from '../../lib/bindingAccess'

import { AwsIamPermissionsView } from './AwsIamPermissionsView'
import { awsRoleName } from './common'
import { ResizableDetailPane } from './detailPane'
import { identityColumns, useAccessOverrides } from './identityTable'
import { BindAnotherIdentity, RetiredBindingBadge } from './shared'

import type { AwsAccount } from '../../types'

export function AwsRolesView({
  teamId,
  accountId,
  roles,
  filter,
  selectedRoleId,
  refreshKey,
  onLoading,
  onCount,
  onPick,
  onAccessChanged,
  onCloseDetail,
  onOpenAgentChat,
}: {
  teamId: string
  accountId: string
  roles: AwsAccount[]
  filter: string
  selectedRoleId?: string
  refreshKey: number
  onLoading?: (loading: boolean) => void
  onCount: (n: number) => void
  onPick: (role: AwsAccount) => void
  onAccessChanged: () => void
  onCloseDetail: () => void
  onOpenAgentChat?: (prompt: string) => void
}) {
  const members = useTeamMembers(teamId)
  const { overrides, setAccess } = useAccessOverrides(onAccessChanged)
  const normalized = filter.trim().toLowerCase()
  const rows = normalized
    ? roles.filter((role) =>
        `${role.roleArn} ${role.accountId} ${role.alias ?? ''}`.toLowerCase().includes(normalized),
      )
    : roles

  useEffect(() => {
    onCount(rows.length)
  }, [rows.length, onCount])

  const selectedRole =
    roles.find((role) => role.roleId === selectedRoleId) ??
    roles.find((role) => role.roleArn === selectedRoleId)

  return (
    <div className="flex-1 flex min-h-0">
      <BindAnotherIdentity
        provider="aws"
        teamId={teamId}
        onBound={onAccessChanged}
        onOpenAgentChat={onOpenAgentChat}
      />
      <div className="flex-1 flex flex-col min-w-0">
        {roles.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-tertiary">
            {t('No roles available for this account.')}
          </div>
        ) : (
          <Table<AwsAccount>
            rows={rows}
            rowKey={(role) => role.roleId}
            onPrimaryAction={onPick}
            empty={t('No matching roles.')}
            storageKey="aws-roles"
            columns={[
              {
                key: 'role',
                header: t('Role'),
                width: 320,
                sortAccessor: (role) => awsRoleName(role.roleArn),
                render: (role) => (
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={clsx(
                          'truncate',
                          role.roleId === selectedRole?.roleId
                            ? 'text-main font-medium'
                            : 'text-primary',
                        )}
                      >
                        {awsRoleName(role.roleArn)}
                      </span>
                      {role.purpose === 'permission-admin' && <RetiredBindingBadge />}
                    </div>
                    {role.alias && (
                      <div className="text-[11.5px] text-tertiary truncate">{role.alias}</div>
                    )}
                  </div>
                ),
              },
              ...identityColumns<AwsAccount>(
                (r) => overrides[r.roleId] ?? r.access,
                members,
                'role',
              ),
            ]}
          />
        )}
      </div>
      {selectedRole && (
        <ResizableDetailPane onClose={onCloseDetail}>
          {(requestClose) => (
            <AwsIamPermissionsView
              teamId={teamId}
              accountId={accountId}
              roleId={selectedRole.roleId}
              roleArn={selectedRole.roleArn}
              refreshKey={refreshKey}
              isRetiredBinding={selectedRole.purpose === 'permission-admin'}
              onLoading={onLoading}
              onAccessChanged={(access) => setAccess(selectedRole.roleId, access)}
              onClose={requestClose}
            />
          )}
        </ResizableDetailPane>
      )}
    </div>
  )
}
