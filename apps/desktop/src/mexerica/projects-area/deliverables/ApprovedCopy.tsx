import { useEffect, useRef, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { CreateDocument } from '../../drive/CreateDocument'
import { openDriveDocument } from '../../drive/open'
import { useDriveApprovedCopies } from '../../drive/useDriveEnabled'

import { readVersion } from './history'

import type { Deliverable } from './contract'
import type { DeliverableVersion } from './history'

// This is a private copy. The project, chat, approval receipt and members are never
// part of what the recipient sees. Drive's own revision numbering starts at one.
export function ApprovedCopy({
  teamId,
  item,
  version,
}: {
  teamId: string
  item: Deliverable
  version: DeliverableVersion
}) {
  const enabled = useDriveApprovedCopies()
  const [open, show] = useState(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  if (!enabled) return null
  const title = t('Copy of {title}', {
    title: `${t('Project')} v${String(version.revision)} · ${version.title}`,
  }).slice(0, 160)
  const read = async () => {
    const exact = await readVersion(teamId, item.projectId, item.id, version.revision)

    if (
      !mounted.current ||
      !version.approval ||
      exact.approval?.id !== version.approval.id ||
      exact.link ||
      exact.revision !== version.revision ||
      exact.content === undefined ||
      exact.content !== version.content
    )
      throw new Error('Approval changed')

    return {
      content: exact.content,
      approvedSource: {
        projectId: item.projectId,
        deliverableId: item.id,
        revision: version.revision,
        receipt: version.approval.id,
      },
    }
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => show(true)}>
        {t('Save to Drive')}
      </Button>
      {open && (
        <CreateDocument
          source={{ kind: 'approved', title, read }}
          teamId={teamId}
          choices={{ bots: [], users: [], groups: [] }}
          target={{ scope: 'personal' }}
          folder=""
          onClose={() => show(false)}
          onCreated={(doc) => {
            show(false)
            openDriveDocument(teamId, doc.id)
          }}
        />
      )}
    </>
  )
}
