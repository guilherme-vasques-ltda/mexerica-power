// The sections of a project's page, in order. Geral, Repositórios and the Wiki live in the project's form;
// every other section is one line below, and the page builds its navigation from this list.
import { createElement } from 'react'

import { t } from '../../i18n'
import { WikiSettings } from '../projects-area/wiki/WikiSettings'

import { ProjectFolders } from './ProjectFolders'

import type { ProjectCapabilities } from './client'
import type { ServerProject } from './contract'
import type { ComponentType } from 'react'

export type ProjectSectionProps = {
  teamId: string
  project: ServerProject
  /** Told of each change a section saves to the project itself, as the server answered it. */
  onSaved: (saved: ServerProject) => void
}

export type ProjectSection = {
  /** Also its anchor on the page: `project-section-<id>`. */
  id: string
  label: () => string
  /** Shown only where the server announces this; none means always. */
  needs?: keyof ProjectCapabilities
  /** None for the parts of the form above (Geral, Repositórios, Wiki). */
  Section?: ComponentType<ProjectSectionProps>
}

export const PROJECT_SECTIONS: ProjectSection[] = [
  { id: 'general', label: () => t('General') },
  { id: 'repositories', label: () => t('Repositories') },
  { id: 'wiki', label: () => t('Wiki'), needs: 'notes' },
  {
    id: 'wiki-updates',
    label: () => t('Automatic updates'),
    needs: 'projectWikiPages',
    Section: ({ teamId, project }) =>
      createElement(WikiSettings, { teamId, projectId: project.id }),
  },
  { id: 'folders', label: () => t('Folders'), needs: 'folders', Section: ProjectFolders },
]

export const sectionAnchor = (id: string) => `project-section-${id}`
