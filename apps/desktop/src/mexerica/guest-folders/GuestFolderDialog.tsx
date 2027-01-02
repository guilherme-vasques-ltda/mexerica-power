import { useState } from 'react'

import { Modal } from '../../components/Modal.tsx'
import { Button } from '../../components/ui/button.tsx'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'
import { copyLinkWithFeedback } from '../../lib/copyLink.ts'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout.tsx'

import { GuestActivityList, GuestMessages } from './GuestActivity.tsx'
import { GuestForm } from './GuestForm.tsx'
import { GuestRow } from './GuestRow.tsx'
import { GuestVersion } from './GuestVersion.tsx'
import { useGuestFolder } from './queries.ts'

type Link = { name: string; url: string }

/** Shown once: the server keeps only a hash of it. */
function NewLink({ link }: { link: Link }) {
  const copy = () =>
    copyLinkWithFeedback(link.url, (value) => navigator.clipboard.writeText(value), {
      onSuccess: () => toast.success(t('Link copied')),
      onError: () => toast.error(t('Could not copy link'), t('Clipboard was blocked.')),
    })

  return (
    <div role="status" className="flex flex-col gap-1.5 rounded-lg bg-surface-sunken p-2.5">
      <p>
        <bdi className="font-medium">{link.name}</bdi> · {t('Copy the link now. It works once.')}
      </p>
      <code dir="ltr" className="select-all break-all text-start text-[12px]">
        {link.url}
      </code>
      <Button type="button" size="sm" className="self-start" onClick={() => void copy()}>
        {t('Copy link')}
      </Button>
    </div>
  )
}

export function GuestFolderDialog({
  teamId,
  sessionId,
  copyId,
  onClose,
  onPrepare,
}: {
  teamId: string
  sessionId: string
  copyId?: string
  onClose: () => void
  onPrepare: (text: string) => void
}) {
  const folder = useGuestFolder(teamId, sessionId)
  const [link, setLink] = useState<Link | null>(null)
  const data = folder.data
  const section = 'border-t border-line-control pt-4'

  return (
    <Modal
      open
      onClose={onClose}
      title={t('External guests')}
      description={t('Guests never open the terminal, run commands or see the Vault.')}
      width={560}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            {t('Close')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-4">
        {!data && folder.isPending && <p role="status">{t('Loading…')}</p>}
        {!data && folder.isError && (
          <div role="alert" className="flex items-center gap-3">
            <p>{t('Could not load the guests')}</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void folder.refetch()}
            >
              {t('Try again')}
            </Button>
          </div>
        )}
        {data && (
          <>
            <GuestVersion
              teamId={teamId}
              sessionId={sessionId}
              copyId={copyId}
              version={data.version}
            />
            <div className={section}>
              <GuestForm teamId={teamId} sessionId={sessionId} onLink={setLink} />
            </div>
            {link && <NewLink key={link.url} link={link} />}
            <section className={`flex flex-col gap-2 ${section}`}>
              <h3 className="font-medium">{t('Guests')}</h3>
              {data.guests.length === 0 ? (
                <p className="text-secondary">{t('No guests yet')}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data.guests.map((guest) => (
                    <GuestRow
                      key={guest.id}
                      teamId={teamId}
                      sessionId={sessionId}
                      guest={guest}
                      onLink={setLink}
                    />
                  ))}
                </ul>
              )}
            </section>
            <GuestMessages messages={data.messages} onPrepare={onPrepare} />
            <div className={section}>
              <GuestActivityList activity={data.activity} />
            </div>
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
