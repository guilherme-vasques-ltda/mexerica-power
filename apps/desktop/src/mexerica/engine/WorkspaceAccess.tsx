import { useMutation } from '@tanstack/react-query'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import type { WorkspaceChoice } from './contract'

type Props = Omit<WorkspaceChoice, 'action'> & { disabled?: boolean }

export function WorkspaceAccess({ teamId, sessionId, runtimeId, version, disabled }: Props) {
  const select = useMutation(
    {
      mutationFn: (choice: WorkspaceChoice) => window.api.engineWorkspace(choice),
      onError: (error) => toast.apiError(t('Could not open folder'), error),
    },
    queryClient,
  )
  const choose = (action: WorkspaceChoice['action'], access: WorkspaceChoice['version']) =>
    select.mutate({ action, version: access, teamId, sessionId, runtimeId })
  const busy = disabled || select.isPending

  if (version === 5)
    return (
      <section className="flex flex-wrap items-center gap-2 pt-2" aria-label={t('Screen')}>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => choose('select', 5)}
        >
          {t('Screen')} · TextEdit
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => choose('disconnect', 5)}
        >
          {t('Disconnect')}
        </Button>
        {select.data && (
          <span role="status">
            {select.variables?.action === 'disconnect' ? t('Disconnected') : t('Connected')}
          </span>
        )}
      </section>
    )

  return (
    <section className="flex flex-wrap items-center gap-2 pt-2" aria-label={t('Choose folder')}>
      <span className="w-full font-medium text-main">{t('Choose folder')}</span>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={() => choose('select', 1)}
      >
        {t('Read only')}
      </Button>
      {version >= 2 && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => choose('select', 2)}
        >
          {t('Edit')}
        </Button>
      )}
      {version >= 3 && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => choose('select', 3)}
        >
          {t('Terminal')}
        </Button>
      )}
      {version === 4 && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => choose('select', 4)}
        >
          {`${t('MCP servers')} · ${t('Skills')}`}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={() => choose('disconnect', version)}
      >
        {t('Disconnect')}
      </Button>
      {select.data && (
        <span role="status" className="w-full text-secondary">
          {select.variables?.action === 'disconnect' ? t('Disconnected') : t('Connected')}
        </span>
      )}
    </section>
  )
}
