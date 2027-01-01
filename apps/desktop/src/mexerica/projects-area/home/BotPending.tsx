import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { ProjectError } from '../../projects/client'

import type { ProjectChatHost } from './Chat'

/** What the chat's place says until the project's Bot is there. */
export function BotPending({
  error,
  retry,
  host,
}: {
  error: unknown
  retry: () => void
  host: ProjectChatHost
}) {
  if (!error)
    return (
      <p className="project-home-empty" role="status">
        {t('Loading…')}
      </p>
    )
  const needsAi = error instanceof ProjectError && error.code === 'project_bot_runtime_required'

  return (
    <div className="project-home-empty" role="alert">
      <p>
        {needsAi
          ? t('This project’s Bot needs an AI. Connect one to this team and open it again.')
          : t('Could not open this project’s Bot.')}
      </p>
      <div className="flex justify-center gap-2">
        {needsAi && host.onOpenSettingsSection && (
          <Button size="sm" onClick={() => host.onOpenSettingsSection?.('workspace.computers')}>
            {t('Open settings')}
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={retry}>
          {t('Try again')}
        </Button>
      </div>
    </div>
  )
}
