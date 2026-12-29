import { useMemo, useRef } from 'react'

import { ARTIFACT_DOCUMENT_TYPE } from '../../components/agent/artifacts/artifactTypography'
import { MessageResponse } from '../../components/agent/MessageResponse'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { SelectionCiteToolbar } from '../citations/SelectionCiteToolbar'

import { documentPositionKey } from './documentPosition'
import { DocumentScroll } from './DocumentScroll'

import type { ArtifactVersion } from '../../components/agent/artifacts/artifactPayload'

export function MarkdownArtifact({
  version,
  teamId,
  draftKey,
  attachment,
}: {
  version: ArtifactVersion
  teamId: string
  draftKey?: string
  attachment: boolean
}) {
  const root = useRef<HTMLElement | null>(null)
  const userId = useCurrentUser()?.id ?? ''
  const { conversationId } = useWorkspaceTab()
  const { artifactId, version: revision, content } = version
  const positionKey = useMemo(
    () =>
      documentPositionKey(
        userId,
        teamId,
        conversationId,
        artifactId,
        revision,
        attachment ? content : undefined,
      ),
    [userId, teamId, conversationId, artifactId, revision, attachment, content],
  )

  return (
    <DocumentScroll key={positionKey} positionKey={positionKey} content={content}>
      <article
        ref={root}
        className="mx-auto w-full max-w-[72ch] px-4 pb-12 pt-6 @[480px]:px-8 @[480px]:pb-16 @[480px]:pt-10"
      >
        <MessageResponse className={ARTIFACT_DOCUMENT_TYPE} teamId={teamId}>
          {content}
        </MessageResponse>
      </article>
      <SelectionCiteToolbar
        rootRef={root}
        draftKey={draftKey}
        target={{ kind: 'file', filePath: version.title, mode: 'document' }}
      />
    </DocumentScroll>
  )
}
