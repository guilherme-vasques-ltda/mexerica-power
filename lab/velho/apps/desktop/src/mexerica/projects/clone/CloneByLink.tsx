import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { updateProject } from '../client'
import { PROJECT_LIMITS } from '../contract'
import { cloneRepository } from '../folders-client'
import { refreshProjects } from '../queries'

import { defaultBranchFor } from './repo-branch'
import { parseRepoLink } from './repo-link'

import type { ServerProject } from '../contract'

/** Adds a GitHub link to the project when missing, then clones it here in the background. */
export function CloneByLink({
  teamId,
  project,
  onSaved,
  onCloneStarted,
}: {
  teamId: string
  project: ServerProject
  onSaved: (saved: ServerProject) => void
  onCloneStarted: () => void
}) {
  const inputId = useId()
  const userId = useCurrentUser()?.id ?? ''
  const [link, setLink] = useState('')
  const start = useMutation(
    {
      mutationFn: async (fullName: string) => {
        const repos = project.repos
        const existing = repos.find(
          (repo) => repo.fullName.toLowerCase() === fullName.toLowerCase(),
        )

        if (!existing) {
          const branch = await defaultBranchFor(teamId, fullName)
          const list = [...repos, { fullName, branch }]

          const saved = await updateProject(teamId, project.id, project.revision, {
            name: project.name,
            repos: list,
            instructions: project.instructions,
            visibility: project.visibility,
            memberIds: project.memberIds,
          })

          onSaved(saved)
          await refreshProjects(teamId, userId)
        }
        await cloneRepository(teamId, project.id, existing?.fullName ?? fullName)
      },
      onSuccess: () => {
        setLink('')
        onCloneStarted()
      },
      onError: (error: unknown) =>
        toast.apiError(t('Could not add the repository to the project'), error, {
          fallback: t("Couldn't clone this repository. Try again."),
        }),
    },
    queryClient,
  )

  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault()
        const fullName = parseRepoLink(link)

        if (!fullName) {
          toast.error(t('Paste a GitHub link like github.com/owner/repo.'))

          return
        }
        const listed = project.repos.some(
          (repo) => repo.fullName.toLowerCase() === fullName.toLowerCase(),
        )

        if (!listed && project.repos.length >= PROJECT_LIMITS.repos) {
          toast.error(t('This project already has 20 repositories.'))

          return
        }
        start.mutate(fullName)
      }}
    >
      <label htmlFor={inputId} className="block space-y-1 text-[12px] text-secondary">
        {t('Repository link')}
        <input
          id={inputId}
          className={`${fieldClass} h-8 w-full px-2 text-[12px]`}
          value={link}
          disabled={start.isPending}
          placeholder="github.com/owner/repo"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setLink(event.target.value)}
        />
      </label>
      <Button
        size="sm"
        variant="secondary"
        type="submit"
        disabled={start.isPending || !link.trim()}
      >
        {t('Clone by link')}
      </Button>
    </form>
  )
}
