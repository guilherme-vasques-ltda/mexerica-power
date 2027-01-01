import { Globe, Search } from 'lucide-react'
import { useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { ModalBody } from '../dialog/ModalLayout'
import { useStorageCapabilities } from '../files/use-bot-files'
import { foldSearch } from '../pages/page-search'

import { DriveLinksSection } from './DriveLinksSection'
import { PagesLinksSection } from './PagesLinksSection'

import type { DriveTarget } from '../drive/contract'

type Entry = {
  teamId?: string
  userId: string
  initialTarget?: DriveTarget | null
  fromPages?: true
}

export function PublicLinksButton({ teamId, userId, initialTarget, fromPages }: Entry) {
  const capabilities = useStorageCapabilities()
  const drive = capabilities.driveLinkInventory === true && Boolean(teamId)
  const pages = capabilities.pages === true || Boolean(fromPages)
  const [open, setOpen] = useState(false)

  if (!drive && !fromPages) return null

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Globe aria-hidden className="size-4" />
        {t('Public links')}
      </Button>
      {open && (
        <PublicLinksDialog
          key={JSON.stringify([userId, teamId])}
          {...{ teamId, userId, initialTarget, drive, pages }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function PublicLinksDialog({
  teamId,
  userId,
  initialTarget,
  drive,
  pages,
  onClose,
}: Omit<Entry, 'fromPages'> & { drive: boolean; pages: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const focusSearch = () => search.current?.focus({ preventScroll: true })
  const words = foldSearch(query).split(/\s+/u).filter(Boolean)

  return (
    <Modal open onClose={onClose} title={t('Public links')} width={720} headerInset="wide">
      <ModalBody className="space-y-6 text-[13px]">
        <label className="relative block">
          <span className="sr-only">{t('Search public links')}</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-tertiary"
          />
          <input
            type="search"
            ref={search}
            placeholder={t('Search public links')}
            className={`${fieldClass} h-9 w-full ps-8 pe-3`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {drive && teamId ? (
          <DriveLinksSection {...{ teamId, userId, initialTarget, focusSearch }} search={words} />
        ) : (
          <Unavailable
            title={t('Drive in this space')}
            message={teamId ? t('Not available on this server') : t('No team selected')}
          />
        )}
        <section className="space-y-3">
          <h3 className="m-0 text-[15px] font-semibold">{t('My pages · This account')}</h3>
          {pages ? (
            <PagesLinksSection {...{ userId, focusSearch }} search={query} />
          ) : (
            <p className="m-0 text-secondary">{t('Not available on this server')}</p>
          )}
        </section>
      </ModalBody>
    </Modal>
  )
}

function Unavailable({ title, message }: { title: string; message: string }) {
  return (
    <section className="space-y-3">
      <h3 className="m-0 text-[15px] font-semibold">{title}</h3>
      <p className="m-0 text-secondary">{message}</p>
    </section>
  )
}
