import type { ServerProject } from './contract'

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase()

/** Projects whose name or a repository matches the search, newest change first. */
export function matchingProjects(projects: ServerProject[], query: string): ServerProject[] {
  const words = plain(query).split(/\s+/u).filter(Boolean)

  return projects
    .filter((project) => {
      const text = plain([project.name, ...project.repos.map((repo) => repo.fullName)].join(' '))

      return words.every((word) => text.includes(word))
    })
    .toSorted((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
}
