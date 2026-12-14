// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { Modal } from '../../components/Modal'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { readExternalThread } from '../plugins/client'

import { CapyTaskActions } from './CapyTaskActions'
import { externalState } from './model'
import { StateWord } from './parts'

/** A Capy conversation as the person may read it: text only, no links followed by themselves. */
export function ExternalTaskDialog({
  teamId,
  connectionId,
  threadId,
  title,
  onClose,
  onTalk,
}: {
  teamId: string
  connectionId: string
  threadId: string
  title: string
  onClose: () => void
  /** Opens the side chat with the captain, the task quoted in an editable draft. */
  onTalk?: () => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const read = useQuery(
    {
      queryKey: [
        ...queryKeys.team(teamId),
        'mexerica-projects',
        userId,
        'thread',
        connectionId,
        threadId,
      ],
      queryFn: () => readExternalThread(teamId, connectionId, threadId),
      retry: false,
      staleTime: 30_000,
    },
    queryClient,
  )
  const detail = read.data

  return (
    <Modal open onClose={onClose} title={title || t('Untitled task')} width={640}>
      <div className="projects-detail space-y-4 p-5 text-sm">
        {read.isPending && <p className="text-tertiary">{t('Loading…')}</p>}
        {(read.isError || (read.isSuccess && !detail)) && (
          <p role="alert">{t('Could not read this conversation right now.')}</p>
        )}
        {detail && (
          <>
            <p className="flex flex-wrap items-center gap-3">
              <StateWord state={externalState(detail)} />
              <span className="text-tertiary">{detail.captain ?? 'Capy'}</span>
            </p>
            {detail.incomplete === 'long_thread' && (
              <p className="text-tertiary">
                {t('This conversation is long; its latest reply is not shown here yet.')}
              </p>
            )}
            {detail.lastReply ? (
              <section>
                <h3 className="mb-1.5 font-medium">{t('Latest reply')}</h3>
                <p className="projects-reply">{detail.lastReply.text}</p>
              </section>
            ) : (
              !detail.incomplete && <p className="text-tertiary">{t('No reply yet.')}</p>
            )}
            {detail.activity.length > 0 && (
              <section>
                <h3 className="mb-1.5 font-medium">{t('Recent activity')}</h3>
                <ul className="list-disc space-y-1 pl-5 text-secondary">
                  {detail.activity.map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
              </section>
            )}
            {detail.pullRequests.length > 0 && (
              <section>
                <h3 className="mb-1.5 font-medium">{t('Changes mentioned')}</h3>
                <ul className="space-y-1">
                  {detail.pullRequests.map((url) => (
                    <li key={url}>
                      <a className="underline" href={url} target="_blank" rel="noreferrer">
                        {url.replace('https://github.com/', '')}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <CapyTaskActions teamId={teamId} connectionId={connectionId} threadId={threadId} />
            {onTalk && (
              <button type="button" className="plugin-button" onClick={onTalk}>
                {t('Talk to the captain about this')}
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
