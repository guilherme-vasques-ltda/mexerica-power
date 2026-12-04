import { useState } from 'react'

import { Modal } from '../components/Modal'
import { Button } from '../components/ui/button'
import { InputGroup, InputGroupInput } from '../components/ui/input-group'
import { t } from '../i18n'

import { gmailManagedElsewhere } from './gmail-contract'
import { useGmailAccounts, useGmailChange } from './use-gmail-accounts'

import type { GmailAccount } from './gmail-contract'

export function GmailAccountRename({ account, teamId }: { account: GmailAccount; teamId: string }) {
  const [name, setName] = useState<string | null>(null)
  const mutation = useGmailChange(teamId)
  const fieldId = `gmail-name-${account.id}`

  if (gmailManagedElsewhere(useGmailAccounts(teamId, true))) return null

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => setName(account.displayName)}
      >
        {t('Rename')}
      </Button>
      <Modal
        open={name !== null}
        title={t('Rename Gmail account')}
        description={account.login}
        appearance="prompt"
        onClose={mutation.isPending ? undefined : () => setName(null)}
      >
        <form
          className="space-y-3 px-4 py-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!name?.trim() || mutation.isPending) return
            mutation.mutate(
              { kind: 'rename', connectionId: account.id, name },
              { onSuccess: () => setName(null) },
            )
          }}
        >
          <label className="text-sm text-main" htmlFor={fieldId}>
            {t('Connection name')}
          </label>
          <InputGroup>
            <InputGroupInput
              id={fieldId}
              maxLength={128}
              value={name ?? ''}
              onChange={(event) => setName(event.target.value)}
            />
          </InputGroup>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setName(null)}
              disabled={mutation.isPending}
            >
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!name?.trim() || mutation.isPending}>
              {t('Save')}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  )
}
