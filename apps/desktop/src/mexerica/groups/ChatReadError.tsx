// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

type Read = { isError: boolean; isFetching: boolean; refetch: () => Promise<unknown> }

/** A retry repeats only the read. Keep the draft and any other sections that loaded. */
export function ChatReadError({ read, message }: { read: Read; message?: string }) {
  if (!read.isError) return null

  return (
    <div role="alert" className="flex items-center gap-2 text-[13px] text-secondary">
      {message ?? t('Could not load conversations')}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={read.isFetching}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => void read.refetch()}
      >
        {t('Retry')}
      </Button>
    </div>
  )
}

export function MentionReadErrors({
  team,
  access,
  chats,
}: {
  team: Read
  access?: Read
  chats: Read
}) {
  if (team.isError) return <ChatReadError read={team} message={t('Failed to load team members')} />
  if (access?.isError)
    return <ChatReadError read={access} message={t('Failed to load participants')} />

  return <ChatReadError read={chats} />
}
