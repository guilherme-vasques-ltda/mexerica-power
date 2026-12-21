import { useState } from 'react'

import { isStartRepoName, startRepoSlug } from '../../../../shared/mexerica/project-start'

import { useGithubOwners } from './useGithubOwners'

import type { StartChoice } from './StartFromScratch'

export function useStartChoice(teamId: string) {
  const githubOwners = useGithubOwners(teamId)
  const [start, setStart] = useState<StartChoice>({
    enabled: false,
    repoName: '',
    repoEdited: false,
    createGithub: false,
    githubTouched: false,
    owner: '',
    isPublic: false,
    understood: false,
  })
  const changeStart = (patch: Partial<StartChoice>) =>
    setStart((old) => {
      const next = { ...old, ...patch }

      if (patch.isPublic === true) {
        next.createGithub = true
        next.githubTouched = true
      }
      if (patch.createGithub === true) {
        next.isPublic = false
        next.githubTouched = true
      }
      if (patch.createGithub === false) {
        next.isPublic = false
        next.understood = false
        next.githubTouched = true
      }

      return next
    })
  const changeName = (value: string) =>
    setStart((old) => (old.repoEdited ? old : { ...old, repoName: startRepoSlug(value) }))
  const value: StartChoice = {
    ...start,
    createGithub: start.githubTouched ? start.createGithub : githubOwners.length > 0,
    owner: start.owner || githubOwners[0]?.accountLogin || '',
  }
  const ready =
    !value.enabled ||
    (isStartRepoName(value.repoName) &&
      (!value.createGithub || Boolean(value.owner)) &&
      (!value.isPublic || value.understood))

  return { start: value, changeStart, changeName, ready }
}
