// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { AccountBots } from '../connector-accounts/ConnectorAccountsPage'
import { NewBotsSwitch } from '../connector-accounts/NewBotsSwitch'
import { nameList } from '../device-apps/model'

import { officialMcpKey } from './use-official-mcp'

import type {
  OfficialMcpAccessReview,
  OfficialMcpConnection,
} from '../../../shared/mexerica/official-mcp'
import type { NewBots, OwnBot } from '../connector-accounts/types'

export function OfficialAccountAccess({
  teamId,
  account,
  usable,
  bots,
  name,
  newBots,
}: {
  teamId: string
  account: OfficialMcpConnection & { id: string }
  usable: boolean
  bots: OwnBot[]
  name: string
  newBots?: NewBots
}) {
  const [draft, setDraft] = useState<OfficialMcpAccessReview | null>(null)
  const [confirming, setConfirming] = useState(false)
  const stale =
    draft !== null &&
    (draft.reviewedAt !== account.updatedAt ||
      draft.before.length !== account.botIds.length ||
      draft.before.some((id, index) => id !== account.botIds[index]))
  const before = new Set(draft?.before ?? account.botIds)
  const after = new Set(draft?.after ?? account.botIds)
  const granted = bots.filter(({ sessionId }) => after.has(sessionId) && !before.has(sessionId))
  const revoked = bots.filter(({ sessionId }) => !after.has(sessionId) && before.has(sessionId))
  const kept = bots.filter(({ sessionId }) => after.has(sessionId) && before.has(sessionId))
  const changed = granted.length + revoked.length
  const picked =
    [...before].filter((id) => !after.has(id)).length +
    [...after].filter((id) => !before.has(id)).length
  const missing = picked !== changed
  const cancel = () => {
    setConfirming(false)
    setDraft(null)
  }
  const save = useMutation(
    {
      mutationFn: (review: OfficialMcpAccessReview) =>
        window.api.mexericaSaveOfficialMcpAccessReview(
          teamId,
          account.provider,
          account.id,
          review,
        ),
      onError: (error) => {
        const conflict = parseAtlasError(error).code === 'connection_policy_changed'

        toast.apiError(
          t('Could not change the Bot access'),
          error,
          conflict
            ? {
                safeDescription: () =>
                  t(
                    'These permissions changed on another screen. Check the current choice and try again.',
                  ),
              }
            : { fallback: t('Check your connection and try again.') },
        )
        if (conflict) cancel()
        else setConfirming(false)
      },
      onSuccess: cancel,
      onSettled: () => queryClient.invalidateQueries({ queryKey: officialMcpKey(teamId) }),
    },
    queryClient,
  )
  const title = (entries: OwnBot[]) => nameList(entries.map(({ title }) => title))
  const cannotApply = stale || missing || (granted.length > 0 && !usable)
  const updating = save.isPending

  return (
    <div className="space-y-3">
      <AccountBots
        bots={bots}
        account={{
          name,
          access: ({ sessionId }) => ({
            allowed: stale ? account.botIds.includes(sessionId) : after.has(sessionId),
            disabled: updating || stale || (!usable && !before.has(sessionId)),
            waiting: before.has(sessionId) && !usable,
            onToggle: (on) => {
              const selected = new Set(after)

              if (on) selected.add(sessionId)
              else selected.delete(sessionId)
              setDraft({
                reviewedAt: draft?.reviewedAt ?? account.updatedAt,
                before: [...before],
                after: [...selected],
              })
            },
          }),
        }}
      />
      {draft && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {(stale || missing) && (
            <p role="status" className="flex-1 text-xs text-secondary">
              {t(
                'These permissions changed on another screen. Check the current choice and try again.',
              )}
            </p>
          )}
          <Button size="sm" variant="secondary" disabled={updating} onClick={cancel}>
            {t('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={changed === 0 || cannotApply || updating}
            onClick={() => setConfirming(true)}
          >
            {t('Review changes')}
          </Button>
        </div>
      )}
      {newBots && (
        <NewBotsSwitch
          name={name}
          newBots={{ ...newBots, disabled: newBots.disabled || draft !== null }}
        />
      )}
      <AppAlertDialog
        open={confirming && !cannotApply}
        icon={null}
        title={name}
        description={
          <ul className="max-h-52 space-y-1 overflow-auto break-words">
            {granted.length > 0 && <li>{t('More access: {bots}', { bots: title(granted) })}</li>}
            {revoked.length > 0 && <li>{t('Less access: {bots}', { bots: title(revoked) })}</li>}
            {kept.length > 0 && <li>{t('No change: {bots}', { bots: title(kept) })}</li>}
          </ul>
        }
        confirmLabel={t('Save access')}
        cancelLabel={t('Keep editing')}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          if (draft && !cannotApply) await save.mutateAsync(draft).catch(() => undefined)
        }}
      />
    </div>
  )
}
