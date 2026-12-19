// A saved project's page: a row of its sections on top, and the sections after the form.
import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { PROJECT_SECTIONS, sectionAnchor } from './project-sections'
import { projectCapabilitiesQuery } from './queries'

import type { ProjectSection, ProjectSectionProps } from './project-sections'

/** The sections this server has, in the order of the list. */
function useSections(teamId: string): ProjectSection[] {
  const userId = useCurrentUser()?.id ?? ''
  const check = useQuery(
    { ...projectCapabilitiesQuery(teamId, userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return PROJECT_SECTIONS.filter((section) => !section.needs || check.data?.[section.needs])
}

/** Whether this server keeps a folder per computer, so the page names the default one. */
export const useFolderSection = (teamId: string) =>
  useSections(teamId).some((section) => section.id === 'folders')

function jump(id: string) {
  const target = document.getElementById(sectionAnchor(id))

  target?.scrollIntoView({ block: 'start' })
  target?.focus({ preventScroll: true })
}

/** Links to each section of the page; shown once there is more than the form. */
export function SectionNav({ teamId }: { teamId: string }) {
  const sections = useSections(teamId)

  if (!sections.some((section) => section.Section)) return null

  return (
    <nav aria-label={t('Project sections')} className="mb-5 flex flex-wrap gap-1.5">
      {sections.map((section) => (
        <button
          key={section.id}
          type="button"
          onClick={() => jump(section.id)}
          className="rounded-full border border-line-control px-3 py-1 text-[12px] text-secondary hover:bg-state-hover hover:text-main focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          {section.label()}
        </button>
      ))}
    </nav>
  )
}

/** Every section below the form, each with its own heading and anchor. */
export function ProjectSections(props: ProjectSectionProps) {
  const sections = useSections(props.teamId)

  return sections.map(({ id, label, Section }) =>
    Section ? (
      <section
        key={id}
        id={sectionAnchor(id)}
        tabIndex={-1}
        aria-label={label()}
        className="mt-8 border-t border-line-control/60 pt-6 text-[13px] text-main focus:outline-none"
      >
        <Section {...props} />
      </section>
    ) : null,
  )
}
