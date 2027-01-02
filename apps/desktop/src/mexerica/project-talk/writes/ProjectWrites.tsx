// What the Agents prepared for this person's requests, and what is saved but not in their folder.
import { useState } from 'react'

import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { request } from '../../projects/client'

import { useProjectWrites } from './queries'
import { RequestCard } from './RequestCard'
import { SavedCard } from './SavedCard'
import { firstSentence, overRequests } from './talk'
import './writes.css'

import type { Talk } from '../../../../shared/mexerica/project-talk'
import type { ProjectWritesOperation } from '../../../../shared/mexerica/project-writes'

export function ProjectWrites({
  teamId,
  projectId,
  projectName,
  talk,
  userId,
}: {
  teamId: string
  projectId: string
  projectName: string
  talk: Talk
  userId: string
}) {
  const { requests, bring, refresh } = useProjectWrites(teamId, projectId, overRequests(talk), true)
  const [busy, setBusy] = useState(false)
  const [dropped, setDropped] = useState<string[]>([])
  const act = async (op: ProjectWritesOperation, failed: string) => {
    setBusy(true)
    try {
      return await request(teamId, op)
    } catch {
      toast.error(failed)

      return null
    } finally {
      await refresh()
      setBusy(false)
    }
  }
  const saveFailed = t('Could not save the changes. Try again.')

  return (
    <>
      {requests.map((one) => (
        <RequestCard
          key={one.messageId}
          request={one}
          projectName={projectName}
          what={firstSentence(
            talk.messages.find(
              (said) => said.replyTo === one.messageId && said.userId === userId && said.agentId,
            )?.text,
          )}
          busy={busy}
          onSave={(changes) => {
            const chosen = changes.map(({ key, shown, original }) => ({ key, shown, original }))

            void act(
              { kind: 'saveProjectWrites', projectId, messageId: one.messageId, chosen },
              saveFailed,
            ).then((result) => {
              if (result) setDropped((result as { dropped: string[] }).dropped)
            })
          }}
          onRefuse={() =>
            void act(
              { kind: 'refuseProjectWrites', projectId, messageId: one.messageId },
              saveFailed,
            )
          }
        />
      ))}
      {(bring.files.length > 0 || dropped.length > 0) && (
        <SavedCard
          list={bring}
          dropped={dropped}
          busy={busy}
          onOpen={() => void request(teamId, { kind: 'openProjectCopy', projectId })}
          onLook={refresh}
          onBring={async (files) => {
            const chosen = files.map(({ key, shown }) => ({ key, shown }))
            const result = (await act(
              { kind: 'bringProjectFiles', projectId, chosen },
              t('Could not bring the files. Try again.'),
            )) as { brought: string[]; kept: string[] } | null

            if (!result) return
            setDropped([])
            if (result.brought.length)
              toast.success(
                result.brought.length === 1
                  ? t('1 file is now in your folder')
                  : t('{n} files are now in your folder', { n: result.brought.length }),
              )
            if (result.kept.length)
              toast.error(
                t('Left as it was in your folder: {files}', { files: result.kept.join(', ') }),
              )
          }}
        />
      )}
    </>
  )
}
