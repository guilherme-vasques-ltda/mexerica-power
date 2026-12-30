import { useQuery } from '@tanstack/react-query'
import { Ellipsis, ExternalLink, Link2, Lock, Pencil, Search, Trash2, Users } from 'lucide-react'
import { useState } from 'react'

import { chatTime } from '../../components/sidebar/chat-preview'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { IconButton } from '../../components/ui/icon-button'
import { InlineRename } from '../../components/ui/inline-rename'
import { fieldClass } from '../../components/ui/input-group'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { AppSelect } from '../../components/ui/select'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'

import { newestFile, pageExpired } from '../../../shared/mexerica/pages'

import { clearPageChecklist } from '../prototypes/checklist'
import { useClock } from '../skyberga/useClock'
import { MonthUsage } from './MonthUsage'
import { PageOutcomes } from './outcomes/PageOutcomes'
import { showPage } from './openPage'
import { PageDeadline } from './PageDeadline'
import { matchingPages } from './page-search'
import { PageThumbnail } from './PageThumbnail'
import { PAGES_KEY, refreshPages } from './refreshPages'
import { ReviewNotice } from './ReviewNotice'
import { SharePageDialog } from './SharePageDialog'
import { TalkToBot } from './TalkToBot'

import type { OpenConversation } from './TalkToBot'
import type { ListedPage, PageVisibility } from '../../../shared/mexerica/pages'

const openOutside = (url: string) => {
  window.open(url, '_blank', 'noopener')

  return true
}

/** Settings › You › My pages: what the person has online, who opens it and the month's usage. */
export function MyPages({ onOpenConversation }: { onOpenConversation?: OpenConversation }) {
  const user = useCurrentUser()
  const now = useClock(Date.now, 30_000)
  const [query, setQuery] = useState('')
  const [access, setAccess] = useState<PageVisibility | 'all'>('all')
  const queryKey = ['user', user?.id, PAGES_KEY] as const
  const list = useQuery(
    {
      queryKey,
      queryFn: () => window.api.mexericaPages({ kind: 'list' }),
      enabled: Boolean(user?.id),
      retry: false,
    },
    queryClient,
  )
  const pages = list.data?.pages ?? []
  const shown = matchingPages(pages, query, access)

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t('My pages')}
        description={t('Pages your Bots made and you published on the web.')}
      />
      {list.isPending && (
        <p role="status" className="text-[13px] text-secondary">
          {t('Loading…')}
        </p>
      )}
      {list.isError && (
        <LoadFailed message={t('Could not load your pages.')} onRetry={() => void refreshPages()} />
      )}
      {list.data && <MonthUsage {...list.data} />}
      {list.data?.pageOutcomes && user?.id && (
        <PageOutcomes key={user.id} userId={user.id} pages={pages} now={now} />
      )}
      {list.data && pages.length === 0 && (
        <p className="rounded-lg border border-line-control px-5 py-8 text-center text-[13px] text-secondary">
          {t('Nothing published yet. Ask a Bot for a page and choose Publish on its card.')}
        </p>
      )}
      {pages.length > 0 && (
        <div className="flex flex-wrap gap-3">
          <label className="relative block min-w-48 flex-1">
            <span className="sr-only">{t('Search pages')}</span>
            <Search
              className="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-tertiary"
              aria-hidden
            />
            <input
              type="search"
              className={`${fieldClass} h-9 w-full pe-3 ps-8 text-[13px]`}
              placeholder={t('Search pages')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <AppSelect
            ariaLabel={t('Who can open it')}
            className="w-full sm:w-56"
            triggerClassName="w-full"
            value={access}
            options={[
              { value: 'all', label: t('All pages') },
              { value: 'private', label: t('Only you') },
              { value: 'link', label: t('Anyone with the link') },
            ]}
            onValueChange={(value) => setAccess(value as PageVisibility | 'all')}
          />
        </div>
      )}
      {pages.length > 0 && shown.length === 0 && (
        <p role="status" className="text-[13px] text-secondary">
          {t('Nothing matches.')}
        </p>
      )}
      {shown.length > 0 && (
        <ul aria-label={t('My pages')} className="m-0 list-none divide-y divide-line-control p-0">
          {shown.map((page) => (
            <PageRow
              key={page.id}
              page={page}
              now={now}
              canHand={list.data?.handsOver === true}
              erasesDrive={list.data?.erasesDrive === true}
              onOpenConversation={onOpenConversation}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function PageRow({
  page,
  now,
  canHand,
  erasesDrive,
  onOpenConversation,
}: {
  page: ListedPage
  now: number
  canHand: boolean
  erasesDrive: boolean
  onOpenConversation?: OpenConversation
}) {
  const userId = useCurrentUser()?.id
  const [renaming, setRenaming] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const { id, version, origin, shows } = page
  const offline = pageExpired(page, now) || page.deleting
  const newest = newestFile(page)
  const Access = page.visibility === 'link' ? Link2 : Lock
  const change = async (op: Parameters<typeof window.api.mexericaPages>[0]) => {
    try {
      await window.api.mexericaPages(op)
      if (op.kind === 'delete' && op.purge && origin && userId) clearPageChecklist(userId, origin)
    } finally {
      await refreshPages()
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <PageThumbnail page={page} />
      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
        <InlineRename
          value={page.title}
          canEdit={!page.deleting}
          editing={renaming}
          onEditingChange={setRenaming}
          onSave={(title) => change({ kind: 'rename', id, version, title })}
          errorTitle={t('Could not rename')}
          ariaLabel={t('Name')}
          maxLength={120}
          className="max-w-full self-start text-[14px] font-medium text-main"
        />
        <span className="flex items-start gap-1.5 text-[12.5px] text-secondary">
          <Access aria-hidden className="mt-[3px] size-3.5 shrink-0" strokeWidth={1.75} />
          <span className="min-w-0">
            {page.visibility === 'link' ? t('Anyone with the link') : t('Only you')}
            {' · '}
            {chatTime(page.updatedAt)}
          </span>
        </span>
        <ReviewNotice review={page.review} />
        <PageDeadline page={page} now={now} change={change} />
        {origin && shows !== null && origin.latest > shows && (
          <span className="text-[12.5px] text-secondary">
            {t('The Drive has a newer version. Update it on the card in the chat.')}
          </span>
        )}
      </div>
      <span className="flex items-center gap-2">
        {!page.deleting && origin && newest && onOpenConversation && (
          <TalkToBot
            title={page.title}
            origin={origin}
            fileId={newest}
            canHand={canHand}
            onOpenConversation={onOpenConversation}
          />
        )}
        {!offline && (
          <IconButton
            label={t('Share')}
            size="lg"
            icon={<Users aria-hidden strokeWidth={1.75} />}
            onClick={() => setSharing(true)}
          />
        )}
        {!offline && (
          <IconButton
            label={t('Open')}
            size="lg"
            icon={<ExternalLink aria-hidden strokeWidth={1.75} />}
            onClick={() => void showPage(page, openOutside)}
          />
        )}
        <Menu>
          <MenuTrigger
            aria-label={t('Actions for {name}', { name: page.title })}
            className="shrink-0 rounded-md p-1.5 text-secondary hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            <Ellipsis className="size-4" />
          </MenuTrigger>
          <MenuContent align="end">
            <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => setRenaming(true)}>
              {t('Rename')}
            </MenuItem>
            <MenuItem
              destructive
              icon={<Trash2 className="size-3.5" />}
              onClick={() => setDeleting(true)}
            >
              {t('Delete page')}
            </MenuItem>
          </MenuContent>
        </Menu>
      </span>
      <SharePageDialog
        page={page}
        open={sharing}
        onClose={() => setSharing(false)}
        onChanged={refreshPages}
        onOpen={openOutside}
      />
      <AppAlertDialog
        open={deleting}
        destructive
        title={erasesDrive ? t('Delete page') : t('Delete this page from the web?')}
        description={
          erasesDrive
            ? t('The page and all its versions in the Bot’s Drive are deleted permanently.')
            : [
                t('The address stops working for everyone and cannot be used again.'),
                origin && t('The file stays in the Bot’s Drive.'),
              ]
                .filter(Boolean)
                .join(' ')
        }
        confirmLabel={t('Delete page')}
        onConfirm={() =>
          change({ kind: 'delete', id, version, ...(erasesDrive ? { purge: true } : {}) })
        }
        onClose={() => setDeleting(false)}
      />
    </li>
  )
}
