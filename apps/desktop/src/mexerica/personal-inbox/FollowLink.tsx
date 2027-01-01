import { useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { linkProblem } from './copy'
import { useFollowLink } from './queries'

import type { InboxAccount } from '../../../shared/mexerica/personal-inbox'
import type { FormEvent } from 'react'

/** A thread the person chooses, by the link of one of its messages. */
export function FollowLink({ teamId, accounts }: { teamId: string; accounts: InboxAccount[] }) {
  const follow = useFollowLink(teamId)
  const [link, setLink] = useState('')
  const [chosen, setChosen] = useState('')
  const linkId = useId()
  const accountId = accounts.find(({ id }) => id === chosen)?.id ?? accounts[0]?.id

  if (!accountId) return null
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!link.trim() || follow.isPending) return
    follow.mutate(
      { accountId, link: link.trim() },
      { onSuccess: ({ error }) => !error && setLink('') },
    )
  }
  const problem = follow.isError ? 'failed' : follow.data?.error

  return (
    <form onSubmit={submit} className="space-y-1.5">
      <label htmlFor={linkId} className="block text-[13px] text-main">
        {t('Follow a thread: paste the link of a Slack message')}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={linkId}
          type="url"
          className={`${fieldClass} h-8 min-w-0 flex-1`}
          placeholder="https://…slack.com/archives/…"
          value={link}
          onChange={(event) => setLink(event.target.value)}
        />
        {accounts.length > 1 && (
          <AppSelect
            size="sm"
            ariaLabel={t('Account')}
            value={accountId}
            onValueChange={setChosen}
            options={accounts.map((account) => ({ value: account.id, label: account.name }))}
          />
        )}
        <Button type="submit" size="sm" disabled={!link.trim() || follow.isPending}>
          {t('Follow thread')}
        </Button>
      </div>
      <p role="status" className="text-[12.5px] text-secondary">
        {problem
          ? linkProblem(problem)
          : follow.isSuccess
            ? t('You are now following this thread.')
            : ''}
      </p>
    </form>
  )
}
