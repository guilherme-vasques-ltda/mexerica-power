// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useEffect, useState } from 'react'

import { t } from '../../i18n'
import { MemoryMethods } from '../methods/MemoryMethods'
import { SharedProjects } from '../project-memory/SharedProjects'

import { Notebooks } from './Notebooks'
import { MemoryPreferences } from './Preferences'
import { Reviews } from './Reviews'

import type { Owner } from './queries'
import type { AgentMemoryScope } from '../../api'
import type { ReactNode } from 'react'

type Tab = AgentMemoryScope | 'notebooks' | 'reviews' | 'methods' | 'projects' | 'preferences'
type Props = {
  owner: Owner
  filter: string
  onCount?: (count: number) => void
  children: (scope: AgentMemoryScope) => ReactNode
}

export function MemoryCenter({ owner, filter, onCount, children }: Props) {
  const [tab, setTab] = useState<Tab>('personal')
  const tabs: { id: Tab; label: string }[] = [
    { id: 'personal', label: t('Personal') },
    { id: 'team', label: t('Team shared') },
    { id: 'notebooks', label: t('Notebooks') },
    { id: 'reviews', label: t('Reviews') },
    { id: 'methods', label: t('Methods') },
    { id: 'projects', label: t('Projects') },
    { id: 'preferences', label: t('Preferences') },
  ]

  useEffect(() => {
    if (tab === 'methods' || tab === 'projects' || tab === 'preferences') onCount?.(0)
  }, [tab, onCount])

  return (
    <>
      <nav
        aria-label={t('Memories')}
        className="flex shrink-0 flex-wrap gap-1 border-b border-line-control/60 px-5 py-2"
      >
        {tabs.map(({ id, label }) => (
          <button
            type="button"
            key={id}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
            className={clsx(
              'h-7 rounded-md px-2.5 text-[12.5px] transition-colors focus-visible:ring-2 focus-visible:ring-line-focus',
              tab === id
                ? 'bg-surface-sunken font-semibold text-main'
                : 'text-secondary hover:bg-state-hover hover:text-main',
            )}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === 'personal' || tab === 'team' ? (
        children(tab)
      ) : (
        <div key={tab} className="min-h-0 flex-1 overflow-auto scrollbar-thin">
          <div className="mx-auto max-w-[820px] space-y-4 px-6 py-5 text-[13px] text-main">
            {tab === 'reviews' && <Reviews owner={owner} filter={filter} onCount={onCount} />}
            {tab === 'preferences' && <MemoryPreferences owner={owner} />}
            {tab === 'notebooks' && <Notebooks owner={owner} filter={filter} onCount={onCount} />}
            {tab === 'projects' && <SharedProjects teamId={owner.teamId} />}
            {tab === 'methods' && <MemoryMethods teamId={owner.teamId} />}
          </div>
        </div>
      )}
    </>
  )
}
