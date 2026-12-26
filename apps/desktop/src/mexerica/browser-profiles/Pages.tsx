import { Input } from '@base-ui/react/input'
import { useState } from 'react'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { focusPage, openPages, sameProfile, savePages } from './dock'
import { exportBookmarks, cleanUrl, library, previewLinks, readLinks, saveLibrary } from './library'
import type { Library, Link } from './library'
import type { BrowserProfile } from '../../../shared/mexerica/browser-profiles'

type Section = 'groups' | 'favorites' | 'history' | 'tabs'
export function Pages({
  tabId,
  profile,
  close,
  address,
}: {
  tabId: string
  profile: BrowserProfile
  close: () => void
  address: string
}) {
  const [section, switchTo] = useState<Section>('tabs')
  const [name, setName] = useState('')
  const [search, query] = useState('')
  const [data, setData] = useState(() => library(profile.id))
  const [batch, preview] = useState<ReturnType<typeof previewLinks>>()
  const [previous, undo] = useState<Library>()
  const temporary = profile.kind === 'temporary'
  const sections = {
    tabs: t('Open tabs'),
    groups: t('Saved tabs'),
    favorites: t('Favorites'),
    history: t('History'),
  }
  const history = section === 'history'
  const links = history ? data.history : data.favorites
  const match = (text: string) =>
    text.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())

  function save(next: Library) {
    try {
      saveLibrary(profile.id, next)
      setData(next)
      undo(data)
      preview(undefined)
    } catch (err) {
      toast.apiError(t('Could not save profile'), err, { fallback: t('Try again.') })
    }
  }
  function open(links: Link[]) {
    openPages(tabId, profile, links)
    close()
  }
  const current = cleanUrl(address)

  async function load(file: File) {
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('File too large')
      preview(previewLinks(links, readLinks(await file.text(), history)))
    } catch (error) {
      toast.apiError(t('Import'), error, { fallback: t('Try again.') })
    }
  }
  const filtered = links.filter((link) => match(link.label + ' ' + link.url))

  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <div className="flex flex-wrap gap-1">
        {(Object.keys(sections) as Section[])
          .filter((k) => !temporary || k === 'tabs')
          .map((k) => (
            <Button
              key={k}
              variant={section === k ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={section === k}
              onClick={() => {
                switchTo(k)
                preview(undefined)
                query('')
                undo(undefined)
              }}
            >
              {sections[k]}
            </Button>
          ))}
      </div>
      <Input
        aria-label={t('Search')}
        placeholder={t('Search')}
        className={fieldClass + ' h-8'}
        value={search}
        onChange={(e) => query(e.target.value)}
      />
      {section === 'tabs' &&
        sameProfile(tabId, profile)
          .filter((tab) => match(tab.browserUrl ?? '') || match(tab.pageMeta?.title ?? ''))
          .map((tab) => (
            <Button
              key={tab.id}
              size="sm"
              variant="ghost"
              className="justify-start"
              onClick={() => {
                focusPage(tab.id)
                close()
              }}
            >
              <bdi className="truncate">
                {tab.pageMeta?.title ||
                  tab.restoredTitle ||
                  cleanUrl(tab.browserUrl) ||
                  t('Browser')}
              </bdi>
            </Button>
          ))}
      {section === 'groups' && (
        <>
          <div className="flex gap-2">
            <Input
              aria-label={t('Name')}
              maxLength={60}
              className={fieldClass + ' h-8 min-w-0 flex-1'}
              value={name}
              placeholder={t('Name')}
              onChange={(e) => setName(e.target.value)}
            />
            <Button
              size="sm"
              disabled={!name.trim() || !savePages(tabId, profile).length}
              onClick={() => {
                const pages = savePages(tabId, profile)

                save({ ...data, groups: [{ name: name.trim(), pages }, ...data.groups] })
                setName('')
              }}
            >
              {t('Save tabs')}
            </Button>
          </div>
          {data.groups
            .filter((g) => match(g.name))
            .map((group, i) => (
              <div key={i} className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-w-0 flex-1 justify-start"
                  onClick={() => open(group.pages)}
                >
                  <bdi className="truncate">{group.name}</bdi> · {group.pages.length}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => save({ ...data, groups: data.groups.filter((g) => g !== group) })}
                >
                  {t('Remove')}
                </Button>
              </div>
            ))}
        </>
      )}
      {(section === 'favorites' || history) && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {!history && current && (
              <Button
                size="sm"
                variant="secondary"
                disabled={links.some((l) => l.url === current)}
                onClick={() =>
                  save({
                    ...data,
                    favorites: [{ url: current, label: new URL(current).host }, ...links],
                  })
                }
              >
                {t('Add')}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const input = document.createElement('input')

                input.type = 'file'
                input.accept = history ? '.json' : '.html,.htm'
                input.onchange = () => {
                  if (input.files?.[0]) void load(input.files[0])
                }
                input.click()
              }}
            >
              {history ? t('Import history') : t('Import bookmarks')} · {history ? 'JSON' : 'HTML'}
            </Button>
            {history ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={!links.length}
                onClick={() => save({ ...data, history: [] })}
              >
                {t('Clear history')}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                disabled={!links.length}
                onClick={() => {
                  exportBookmarks(links)
                }}
              >
                {t('Export')}
              </Button>
            )}
          </div>
          {batch && (
            <div className="space-y-2 rounded-xl bg-surface-panel p-3">
              <bdi>{profile.name}</bdi> · {batch.links.length} · {t('Duplicates')}{' '}
              {batch.duplicates} · {t('Skipped')} {batch.skipped}
              <p className="truncate text-tertiary">
                {[...new Set(batch.links.map((l) => new URL(l.url).host))].slice(0, 6).join(', ')}
              </p>
              <Button
                size="sm"
                disabled={!batch.links.length}
                onClick={() => save({ ...data, [section]: [...links, ...batch.links] })}
              >
                {t('Import')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => preview(undefined)}>
                {t('Cancel')}
              </Button>
            </div>
          )}
          <div className="max-h-64 overflow-y-auto">
            {filtered.map((link) => (
              <div className="flex items-center gap-2" key={link.url}>
                <Button
                  size="sm"
                  title={link.url}
                  className="min-w-0 flex-1 justify-start"
                  variant="ghost"
                  onClick={() => open([link])}
                >
                  <bdi className="truncate">{link.label}</bdi>
                  <bdi className="truncate text-tertiary">{link.url}</bdi>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => save({ ...data, [section]: links.filter((l) => l !== link) })}
                >
                  {t('Remove')}
                </Button>
              </div>
            ))}
          </div>
        </>
      )}
      {previous && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            save(previous)
            undo(undefined)
          }}
        >
          {t('Undo')}
        </Button>
      )}
    </div>
  )
}
