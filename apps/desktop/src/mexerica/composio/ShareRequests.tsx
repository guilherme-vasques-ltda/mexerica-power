import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { memberDisplayName, useTeamMembers } from '../../lib/bindingAccess'

import { ConnectionLogo } from './ConnectionLogo'
import { useApproveShare, useDeclineShare, useShareRequests } from './use-team-connections'

import type { ShareRequest } from './team-contract'

function ApproveDialog({
  teamId,
  request,
  requester,
  onClose,
}: {
  teamId: string
  request: ShareRequest
  requester: string
  onClose: () => void
}) {
  const [opened] = useState(request)
  const [name, setName] = useState(opened.preview.name ?? '')
  const approve = useApproveShare(teamId)
  const decline = useDeclineShare(teamId)
  const trimmed = name.trim()
  const changed = trimmed !== '' && trimmed !== (opened.preview.name ?? '')
  const blocked = !opened.preview.nameAvailable && !changed
  const busy = approve.isPending || decline.isPending
  const fieldId = `share-name-${opened.connectionId}`

  return (
    <Modal open title={t('Share with the team?')} onClose={onClose}>
      <form
        className="space-y-3 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (busy || blocked) return
          approve.mutate(
            {
              connectionId: opened.connectionId,
              revision: opened.preview.revision,
              ...(changed ? { name: trimmed } : {}),
            },
            { onSuccess: onClose, onError: onClose },
          )
        }}
      >
        <dl className="space-y-1 text-[12.5px]">
          <div className="flex gap-2">
            <dt className="text-tertiary">{t('Requested by')}</dt>
            <dd className="min-w-0 truncate text-main">{requester}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-tertiary">{t('Account')}</dt>
            <dd className="min-w-0 truncate text-main">{opened.identity ?? opened.serviceName}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-tertiary">{t('In the team')}</dt>
            <dd className="min-w-0 truncate text-main">
              {changed
                ? trimmed
                : opened.preview.name === null
                  ? opened.preview.displayName
                  : t('{name} · number {number}', {
                      name: opened.preview.displayName,
                      number: String(opened.preview.number),
                    })}
            </dd>
          </div>
        </dl>
        <label htmlFor={fieldId} className="block text-[12px] text-secondary">
          {t('Name in the team')}
        </label>
        <InputGroup>
          <InputGroupInput
            id={fieldId}
            maxLength={120}
            placeholder={opened.preview.displayName}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </InputGroup>
        {blocked && (
          <p role="status" className="text-[12px] text-secondary">
            {t('This name is already used in the team. Choose another one to approve.')}
          </p>
        )}
        <p className="text-[12px] text-tertiary">
          {t(
            'Once shared, it leaves its owner’s private connections and only the members you allow use it.',
          )}
        </p>
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() =>
              decline.mutate(opened.connectionId, { onSuccess: onClose, onError: onClose })
            }
          >
            {t('Decline')}
          </Button>
          <Button type="submit" size="sm" disabled={busy || blocked}>
            {t('Approve')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Pending requests to share a member's own connection, for an administrator to decide. */
export function ShareRequests({ teamId }: { teamId: string }) {
  const requests = useShareRequests(teamId, true)
  const members = useTeamMembers(teamId)
  const [reviewing, setReviewing] = useState<ShareRequest | null>(null)
  const nameOf = (id: string) => {
    const found = members.find((member) => member.id === id)

    return found ? memberDisplayName(found) : t('A member')
  }

  if (!requests?.length) return null

  return (
    <div className="mt-3">
      <h3 className="px-2 text-[12px] font-medium text-secondary">{t('Requests to share')}</h3>
      <div className="-mx-2">
        {requests.map((request) => (
          <div key={request.connectionId} className="flex items-center gap-3 rounded-lg px-2 py-2">
            <ConnectionLogo teamId={teamId} toolkit={request.toolkit} name={request.serviceName} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium text-main">
                {request.preview.displayName}
              </span>
              <span className="block truncate text-[12px] text-secondary">
                {`${request.identity ?? request.serviceName} · ${t('Requested by {name}', {
                  name: nameOf(request.requestedBy),
                })}`}
              </span>
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setReviewing(request)}
            >
              {t('Review')}
            </Button>
          </div>
        ))}
      </div>
      {reviewing && (
        <ApproveDialog
          key={reviewing.connectionId}
          teamId={teamId}
          request={reviewing}
          requester={nameOf(reviewing.requestedBy)}
          onClose={() => setReviewing(null)}
        />
      )}
    </div>
  )
}
