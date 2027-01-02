import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { ProjectError, updateProject } from '../client'
import { PROJECT_LIMITS } from '../contract'
import { publishLocal } from '../folders-client'
import { refreshProjects } from '../queries'

import { GithubRepoOptions } from './GithubRepoOptions'
import { publishErrorText } from './errorText'
import { useGithubOwners } from './useGithubOwners'

import type { ServerProject } from '../contract'

export function PublishFolderDialog({
  teamId,
  userId,
  project,
  folderName,
  onClose,
  onSaved,
  onPublished,
}: {
  teamId: string
  userId: string
  project: ServerProject
  folderName: string
  onClose: () => void
  onSaved: (saved: ServerProject) => void
  onPublished: () => Promise<unknown> | void
}) {
  const owners = useGithubOwners(teamId)
  const [owner, setOwner] = useState('')
  const [isPublic, setPublic] = useState(false)
  const [understood, setUnderstood] = useState(false)
  const activeOwner = owner || owners[0]?.accountLogin || ''
  const publish = useMutation(
    {
      mutationFn: async () => {
        const result = await publishLocal(teamId, project, folderName, activeOwner, isPublic)
        const listed = project.repos.some(
          (repo) => repo.fullName.toLowerCase() === result.fullName.toLowerCase(),
        )

        if (!listed)
          onSaved(
            await updateProject(teamId, project.id, project.revision, {
              name: project.name,
              repos: [...project.repos, { fullName: result.fullName, branch: result.branch }],
              instructions: project.instructions,
              visibility: project.visibility,
              memberIds: project.memberIds,
            }),
          )

        return result
      },
      onSuccess: async () => {
        toast.success(t('Published to GitHub'))
        await refreshProjects(teamId, userId)
        await onPublished()
        onClose()
      },
      onError: (error: unknown) => {
        if (error instanceof ProjectError) toast.error(publishErrorText(error))
        else toast.error(t("Couldn't publish this folder. Try again."))
      },
    },
    queryClient,
  )

  const submit = () => {
    if (!activeOwner) return
    if (project.repos.length >= PROJECT_LIMITS.repos) {
      toast.error(t('This project already has 20 repositories.'))

      return
    }
    publish.mutate()
  }

  return (
    <Modal open onClose={publish.isPending ? undefined : onClose} title={t('Publish to GitHub')}>
      <ModalBody>
        <div className="space-y-3">
          <p className="break-all text-[13px] font-medium text-main">{folderName}</p>
          <GithubRepoOptions
            teamId={teamId}
            mode="publish"
            createGithub
            owner={activeOwner}
            onOwnerChange={setOwner}
            isPublic={isPublic}
            onPublicChange={setPublic}
            understood={understood}
            onUnderstoodChange={setUnderstood}
          />
        </div>
      </ModalBody>
      <ModalFooter>
        <Button size="sm" variant="ghost" disabled={publish.isPending} onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          disabled={!activeOwner || (isPublic && !understood) || publish.isPending}
          onClick={submit}
        >
          {publish.isPending ? t('Publishing…') : t('Publish')}
        </Button>
      </ModalFooter>
    </Modal>
  )
}
