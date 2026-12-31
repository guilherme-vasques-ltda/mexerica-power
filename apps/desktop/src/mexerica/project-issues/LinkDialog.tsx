// Linking a project: which account, and which part of its Linear shows here.
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { useIssueChange } from './actions'
import { LinkScopeList } from './LinkScopeList'
import { readOptions } from './options'
import { issueKeys } from './queries'

import type { ScopeKind } from '../../../shared/mexerica/project-issues/model'
import type { Where } from './queries'

const kinds = (): [ScopeKind, string, string][] => [
  ['team', t('One team'), t('All its issues')],
  ['project', t('One project'), t('Only those of that Linear project')],
  ['all', t('Everything'), t('Every team I can see')],
]

export function LinkDialog({
  at,
  current,
  onClose,
  onConnect,
}: {
  at: Where
  /** The link being changed; none for a new one. */
  current?: { kind: ScopeKind; id: string | null; revision: number }
  onClose: () => void
  onConnect?: () => void
}) {
  const [chosen, setChosen] = useState<string>()
  const [kind, setKind] = useState<ScopeKind>(current?.kind ?? 'team')
  const [id, setId] = useState<string>(current?.id ?? '')
  const save = useIssueChange(at)
  const accounts = useQuery(
    { queryKey: [...issueKeys.all(at), 'accounts'], queryFn: () => readOptions(at) },
    queryClient,
  )
  const list = accounts.data?.accounts.filter((account) => account.status === 'active') ?? []
  const accountId = chosen ?? list[0]?.id
  const account = list.find((each) => each.id === accountId)
  const ready = Boolean(accountId) && (kind === 'all' || Boolean(id))

  const submit = () =>
    save.mutate(
      {
        op: {
          kind: 'projectIssueSaveLink',
          projectId: at.projectId,
          accountId: accountId!,
          scope: kind === 'all' ? { kind } : { kind, id },
          expectedRevision: current?.revision,
        },
        failed: t('Could not link Linear'),
      },
      { onSuccess: onClose },
    )

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Link to Linear')}
      width={540}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={!ready || save.isPending} onClick={submit}>
            {save.isPending ? t('Linking…') : t('Link|action')}
          </Button>
        </div>
      }
    >
      <div className="px-5 pb-4">
        {' '}
        {accounts.isPending ? (
          <p role="status" className="text-[13px] text-tertiary">
            {t('Loading…')}
          </p>
        ) : accounts.isError ? (
          <div className="grid justify-items-start gap-2 text-[13px] text-secondary">
            <p>{t('Could not load your Linear accounts.')}</p>
            <Button variant="secondary" size="sm" onClick={() => void accounts.refetch()}>
              {t('Try again')}
            </Button>
          </div>
        ) : list.length === 0 ? (
          <div className="grid justify-items-start gap-2 text-[13px] text-secondary">
            <p>{t('Connect your Linear account first. Then link this project.')}</p>
            {onConnect && (
              <Button size="sm" onClick={onConnect}>
                {t('Connect my account')}
              </Button>
            )}
          </div>
        ) : (
          <div className="grid gap-3 text-[13px]">
            <div className="grid gap-1">
              <span className="font-semibold text-main">{t('Account')}</span>
              <AppSelect
                ariaLabel={t('Account')}
                value={accountId ?? ''}
                onValueChange={(value) => {
                  setChosen(value)
                  setId('')
                }}
                options={list.map((each) => ({
                  value: each.id,
                  label: [each.linearUser ?? each.name, each.organization?.name]
                    .filter(Boolean)
                    .join(' · '),
                }))}
              />
              {account?.source === 'workspace' && (
                <p className="text-[12px] text-tertiary">
                  {t('This is the team account: it only reads. Changes need your own account.')}
                </p>
              )}
            </div>
            <div className="grid gap-1.5">
              <span id="issue-scope" className="font-semibold text-main">
                {t('What shows in this project')}
              </span>
              <RadioGroup
                aria-labelledby="issue-scope"
                value={kind}
                onValueChange={(value) => {
                  setKind(value as ScopeKind)
                  setId('')
                }}
                className="grid grid-cols-3 gap-2"
              >
                {kinds().map(([value, name, text]) => (
                  <Radio.Root
                    key={value}
                    value={value}
                    className="cursor-pointer rounded-xl border border-line-control px-3 py-2.5 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus data-[checked]:border-action-primary data-[checked]:bg-state-selected"
                  >
                    <strong className="block font-semibold text-main">{name}</strong>
                    <small className="block text-[12px] text-secondary">{text}</small>
                  </Radio.Root>
                ))}
              </RadioGroup>
            </div>
            {kind === 'all' ? (
              <p className="text-secondary">
                {t('Each person in the project sees only what their own Linear account allows.')}
              </p>
            ) : (
              <LinkScopeList
                key={`${accountId}:${kind}`}
                at={at}
                accountId={accountId!}
                kind={kind}
                value={id}
                onChange={setId}
                className={fieldClass}
              />
            )}
            <p className="text-[12px] text-secondary">
              {t(
                'When you link, your Tasks update Linear in your name: the issue gets its status, short comments, the Task title and the PR address.',
              )}
            </p>
          </div>
        )}
      </div>
    </Modal>
  )
}
