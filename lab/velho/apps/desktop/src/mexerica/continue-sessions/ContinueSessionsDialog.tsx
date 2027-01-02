import { useCallback } from 'react'

import { ClaudeCodeIcon, CodexIcon } from '../../components/agent/panel/icons'
import { useLocalSessionImport } from '../../components/agent/panel/importLocalSession'
import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { useNewConversationRuntime } from '../../components/agent/panel/useNewConversationRuntime'
import { Modal } from '../../components/Modal'
import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'

import { useLocalSessions } from './useLocalSessions'

const SHOWN = 20
const PROGRAM = {
  'claude-code': { name: 'Claude Code', Icon: ClaudeCodeIcon },
  codex: { name: 'Codex', Icon: CodexIcon },
}

export function ContinueSessionsDialog({
  teamId,
  onOpen,
  onClose,
}: {
  teamId: string
  onOpen: (sessionId: string, title?: string) => void
  onClose: () => void
}) {
  const { newConversationRuntime: runtime, runtimeInstancesLoading: loading } =
    useNewConversationRuntime(teamId)
  const sessions = useLocalSessions(SHOWN)
  const openConversation = useCallback(
    async (sessionId: string, title?: string) => onOpen(sessionId, title),
    [onOpen],
  )
  const { importSession } = useLocalSessionImport({ teamId, runtime, openConversation })

  return (
    <Modal
      open
      title={t('Continue a conversation')}
      appearance="prompt"
      width={520}
      onClose={onClose}
    >
      <div className="titlebar-no-drag space-y-3 px-5 pt-1 pb-5">
        <p className="text-[13px] leading-relaxed text-secondary">
          {runtime
            ? t(
                'The messages come with it and you go on with {name}. The original stays as it is on this computer.',
                { name: runtime.label },
              )
            : !loading && t('Connect your AI first. Then choose a conversation here.')}
        </p>
        {sessions.isError && (
          <LoadFailed
            message={t('Failed to load sessions')}
            onRetry={() => void sessions.refetch()}
          />
        )}
        {sessions.isLoading && (
          <p role="status" className="text-[13px] text-tertiary">
            {t('Loading...')}
          </p>
        )}
        <ul className="max-h-[50vh] overflow-y-auto scrollbar-thin">
          {sessions.data?.map((session) => {
            const { name, Icon } = PROGRAM[session.source]

            return (
              <li key={session.id}>
                <button
                  type="button"
                  disabled={!importSession}
                  onClick={() => {
                    importSession?.(session)
                    onClose()
                  }}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left outline-none enabled:hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus disabled:opacity-60"
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] text-main">{session.title}</span>
                    <span className="block truncate text-[12px] text-tertiary">
                      {name} · {session.subtitle} · {relativeTimeFromNow(session.updatedAt)}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </Modal>
  )
}
