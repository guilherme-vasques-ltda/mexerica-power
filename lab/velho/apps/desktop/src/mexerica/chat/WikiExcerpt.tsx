import { queryOptions, useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { listDocuments, readDocument } from '../drive/client'
import { shortDate } from '../files/labels'

import type { DriveDoc, DriveEntry } from '../drive/contract'

function snapshot(teamId: string, userId: string, id: string) {
  return queryOptions({
    queryKey: queryKeys.wikiSnapshot(teamId, userId, id),
    queryFn: () => readDocument(teamId, id, 'wiki'),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    enabled: Boolean(id),
  })
}

function published(doc?: DriveEntry) {
  return doc && !doc.archived && doc.version === doc.publishedVersion && doc.scope === 'team'
}

type Props = {
  teamId: string
  userId: string
  onClose: () => void
  onInsert: (text: string) => void
}

export function WikiExcerpt({ teamId, userId, onClose, onInsert }: Props) {
  const [search, setSearch] = useState('')
  const [id, setId] = useState('')
  const [excerpt, select] = useState<{ page: DriveDoc; text: string }>()
  const [busy, setBusy] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const query = useDebouncedValue(search, 220)
  const pages = useQuery(
    {
      queryKey: queryKeys.wikiSearch(teamId, userId, query),
      queryFn: () => listDocuments(teamId, true, query),
      gcTime: 0,
      staleTime: 0,
      retry: false,
    },
    queryClient,
  )
  const page = useQuery(snapshot(teamId, userId, id), queryClient)
  const options = (pages.isError ? [] : (pages.data ?? [])).filter(published)
  const visible = page.data
  const show =
    !page.isError &&
    !page.isFetching &&
    published(visible) &&
    visible?.id === id &&
    options.some((item) => item.id === id)
  const valid = show && excerpt?.page === visible && excerpt.text

  async function insert() {
    if (!valid || busy) return
    const node = panel.current

    setBusy(true)
    try {
      // Recheck the published revision and access just before copying a quotation.
      const current = await queryClient.query(snapshot(teamId, userId, id))

      if (!node?.isConnected) return
      if (
        !published(current) ||
        current.id !== id ||
        current.version !== excerpt.page.version ||
        current.edition !== excerpt.page.edition ||
        current.content !== excerpt.page.content
      ) {
        select(undefined)

        return toast.error(t('The Wiki page changed. Select the text again.'))
      }
      const source = [
        t('Wiki'),
        current.title,
        t('Version {version}', { version: current.version }),
        shortDate(current.updatedAt),
      ]
      const quote = excerpt.text
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n')

      onInsert(`${source.join(' · ')}\n${quote}`)
    } catch (error) {
      if (node?.isConnected) toast.apiError(t('Drive is unavailable.'), error)
    } finally {
      if (node?.isConnected) setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={t('Quote a Wiki page')} width={540}>
      <div ref={panel} className="space-y-3 px-5 pb-5">
        <input
          className={`${fieldClass} h-9`}
          aria-label={t('Search documents')}
          placeholder={t('Search documents')}
          disabled={busy}
          value={search}
          maxLength={120}
          onChange={(event) => {
            setSearch(event.target.value)
            setId('')
            select(undefined)
          }}
        />
        <AppSelect
          ariaLabel={t('Published Wiki page')}
          placeholder={t('Published Wiki page')}
          value={id}
          onValueChange={(value) => {
            setId(value)
            select(undefined)
          }}
          disabled={busy || !options.length || query !== search.trim()}
          options={options.map((item) => ({
            value: item.id,
            label: item.title,
            description: shortDate(item.updatedAt),
          }))}
        />
        {show && (
          <label className="block space-y-2 text-xs text-secondary">
            <span>{t('Select the passage to add to your draft.')}</span>
            <textarea
              key={visible.version}
              className={`${fieldClass} py-2`}
              rows={9}
              value={visible.content}
              readOnly
              onSelect={(event) => {
                const field = event.currentTarget
                const text = field.value.slice(field.selectionStart, field.selectionEnd).trim()

                select({ page: visible, text })
              }}
            />
          </label>
        )}
        {pages.isFetching || page.isFetching ? <p role="status">{t('Loading…')}</p> : null}
        {(pages.isError || page.isError) && (
          <Button variant="secondary" onClick={() => void (pages.isError ? pages : page).refetch()}>
            {t('Retry')}
          </Button>
        )}
        {pages.isSuccess && !pages.isFetching && !options.length && (
          <p role="status">{t('No results')}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button disabled={!valid || busy} onClick={() => void insert()}>
            {t('Add to draft')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
