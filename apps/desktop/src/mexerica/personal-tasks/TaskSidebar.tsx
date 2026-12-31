import { Inbox, List as ListIcon, Plus } from 'lucide-react'
import { useMemo } from 'react'

import { t } from '../../i18n'

import { INBOX } from './contract'
import { filters, history } from './filters'
import { filterCounts } from './groups'
import type { Reserved } from './groups'

import type { Feature, Item, List } from './contract'

export function TaskSidebar({
  today,
  zone,
  reserved,
  search,
  setSearch,
  show,
  items,
  lists,
  features,
  contextName,
  blocked,
  setFilter,
  newList,
}: {
  today: string
  zone: string
  reserved: Reserved
  search: string
  setSearch: (search: string) => void
  show: string
  items: readonly Item[]
  lists: readonly List[]
  features: ReadonlySet<Feature>
  contextName?: string
  blocked: boolean
  setFilter: (key: string) => void
  newList: () => void
}) {
  const counts = useMemo(
    () => filterCounts(items, today, zone, reserved),
    [items, today, zone, reserved],
  )
  const historyFilters = history().filter(
    ({ key }) => key !== 'archived' || features.has('archive'),
  )
  const navButton = ({ key, label, icon: Icon }: ReturnType<typeof filters>[number]) => (
    <button type="button" key={key} aria-pressed={show === key} onClick={() => setFilter(key)}>
      <Icon size={17} aria-hidden />
      <span>{label}</span>
      <small>{counts[key]}</small>
    </button>
  )

  return (
    <nav className="personal-task-sidebar" aria-label={t('My tasks filters')}>
      <h2>{t('My tasks')}</h2>
      <p className="personal-task-context">
        {contextName ? t('Private · {team}', { team: contextName }) : t('Private in this team')}
      </p>
      <input
        type="search"
        aria-label={t('Search')}
        placeholder={t('Search')}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {filters().map(navButton)}
      <div className="personal-task-lists-heading">
        <h3>{t('Lists')}</h3>
      </div>
      {[{ id: INBOX, name: t('Inbox|personalTasks') }, ...lists].map(({ id, name }) => (
        <button type="button" key={id} aria-pressed={show === id} onClick={() => setFilter(id)}>
          {id === INBOX ? <Inbox size={16} aria-hidden /> : <ListIcon size={16} aria-hidden />}
          <span>{name}</span>
          <small aria-hidden>
            {
              items.filter((item) => item.listId === id && !item.completedAt && !item.archivedAt)
                .length
            }
          </small>
        </button>
      ))}
      <button type="button" className="personal-task-new-list" disabled={blocked} onClick={newList}>
        <Plus size={16} aria-hidden />
        {t('New list')}
      </button>
      <div className="personal-task-lists-heading">
        <h3>{t('History|personalTasks')}</h3>
      </div>
      {historyFilters.map(navButton)}
    </nav>
  )
}
