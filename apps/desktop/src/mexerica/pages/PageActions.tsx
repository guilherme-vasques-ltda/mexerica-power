import { Globe, RefreshCw, Users } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { pageExpired } from '../../../shared/mexerica/pages'

import { ReviewNotice } from './ReviewNotice'
import { SharePageDialog } from './SharePageDialog'

import type { Publication } from '../../../shared/mexerica/pages'
import type { ReadyPage, usePublication } from './usePublication'
import type { OpenLink } from '../../components/agent/panel/LocalUrlChip'

/** Publish, update and share, on the card of a Bot's page. Nothing goes online unconfirmed. */
export function PageActions({
  state,
  onOpen,
}: {
  state: ReturnType<typeof usePublication>
  onOpen: OpenLink | undefined
}) {
  const [sharing, setSharing] = useState(false)
  const { publication, outdated, preparing, ready } = state

  if (!publication) return null
  const { page } = publication
  const expired = page && pageExpired(page)

  return (
    <>
      {expired && <span className="text-[12.5px] text-warning">{t('Expired')}</span>}
      <ReviewNotice review={page?.review} />
      {page && !expired && (
        <Button variant="secondary" size="sm" onClick={() => setSharing(true)}>
          <Users aria-hidden className="size-3.5" strokeWidth={1.75} />
          {t('Share')}
        </Button>
      )}
      {(!page || outdated) && (
        <Button size="sm" disabled={preparing} onClick={() => void state.prepare()}>
          {page ? (
            <RefreshCw aria-hidden className="size-3.5" strokeWidth={1.75} />
          ) : (
            <Globe aria-hidden className="size-3.5" strokeWidth={1.75} />
          )}
          {page ? t('Update page') : t('Publish')}
        </Button>
      )}
      <AppAlertDialog
        open={ready !== null}
        icon={<Globe className="h-4 w-4" strokeWidth={2} />}
        title={ready?.page ? t('Update the published page?') : t('Publish this page?')}
        description={ready && <Consequences ready={ready} publication={publication} />}
        confirmLabel={ready?.page ? t('Update page') : t('Publish')}
        onConfirm={state.confirm}
        onClose={state.cancel}
      />
      {page && !expired && (
        <SharePageDialog
          page={page}
          open={sharing}
          onClose={() => setSharing(false)}
          onChanged={state.refresh}
          onOpen={onOpen}
        />
      )}
    </>
  )
}

function Consequences({ ready, publication }: { ready: ReadyPage; publication: Publication }) {
  const { page, missing } = ready

  return (
    <div className="flex flex-col gap-2">
      <p className="m-0">
        {!page
          ? t('It gets its own address on the web. Only you can open it until you share it.')
          : page.visibility === 'link'
            ? page.reviewsPublicChanges
              ? t('Public changes are reviewed before they go live.')
              : t('The address stays the same. Anyone with the link will see this version.')
            : t('The address stays the same. Only you can open it.')}
      </p>
      <p className="m-0">
        {page
          ? t('Updating does not use up your pages for the month.')
          : publication.used >= publication.limit
            ? t('You have used all your pages for this month.')
            : t('You will use {used} of {limit} pages this month.', {
                used: String(publication.used + 1),
                limit: String(publication.limit),
              })}
      </p>
      {missing.length > 0 && (
        <p className="m-0">
          {t('Some parts may not work online: {missing}', {
            missing: `${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}`,
          })}
        </p>
      )}
    </div>
  )
}
