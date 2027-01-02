import clsx from 'clsx'

import { ONLY_FOUND, SettingsFind, useFound } from '../voice/settings-find.ts'

import { sky } from './copy.ts'
import { SECTIONS } from './settings-sections.ts'

import type { ReactNode } from 'react'
import type { SectionId } from './settings-sections.ts'

/** One section of Skyberga's settings. The others stay on the page, hidden, with what is half done. */
export function SettingsPanel({
  id,
  open,
  children,
}: {
  id: SectionId
  open: boolean
  children: ReactNode
}) {
  const { icon: Icon, name, about } = SECTIONS[id]
  const { find, here, mark } = useFound(sky(name))

  return (
    <section
      data-section={id}
      data-found={mark}
      hidden={find === null && !open}
      className={clsx('mb-10', find !== null && !here && ONLY_FOUND)}
    >
      <header className="flex items-start gap-2.5">
        <Icon aria-hidden className="mt-0.5 size-[18px] shrink-0 text-action-primary" />
        <div className="-mb-3 min-w-0">
          <h2 className="text-[15px] font-semibold text-main">{sky(name)}</h2>
          <p className="mt-0.5 text-[12.5px] text-secondary">{sky(about)}</p>
        </div>
      </header>
      <SettingsFind.Provider value={here ? null : find}>{children}</SettingsFind.Provider>
    </section>
  )
}
