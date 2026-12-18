import clsx from 'clsx'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { skillProblemText } from '../skill-problem'

import { linkSource } from './contract'

import type { SkillScope } from '../../api'

/** Links a skill added here to its folder on GitHub; nothing in the skill changes until an update. */
export function LinkSkillDialog({
  teamId,
  scope,
  name,
  open,
  onClose,
  onLinked,
}: {
  teamId: string
  scope: SkillScope
  name: string
  open: boolean
  onClose: () => void
  onLinked: () => void
}) {
  const [repo, setRepo] = useState('')
  const [branch, setBranch] = useState('')
  const [folder, setFolder] = useState('')
  const [pending, setPending] = useState(false)

  const submit = async () => {
    setPending(true)
    try {
      const result = await window.api.mexericaSkillLinkLink(
        teamId,
        name,
        linkSource(repo, branch, folder),
        scope,
      )

      toast.success(
        t('Linked to {repo}', { repo: result.repo }),
        result.upToDate
          ? t('It matches the version on GitHub.')
          : t('GitHub has a different version. Check it to review and update.'),
      )
      onLinked()
      onClose()
    } catch (err) {
      toast.apiError(t('Could not link the skill'), err, {
        safeDescription: (code) => skillProblemText(code, false),
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => !pending && onClose()}
      title={t('Link {name} to GitHub', { name })}
      width={480}
      closeOnBackdrop={false}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={pending || !repo.trim()}
            onClick={() => void submit()}
          >
            {t('Link')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-3 text-[12.5px]">
        <label className="flex flex-col gap-1">
          <span className="text-secondary">{t('Repository')}</span>
          <input
            className={clsx(fieldClass, 'h-8')}
            value={repo}
            disabled={pending}
            placeholder="owner/repo"
            onChange={(event) => setRepo(event.target.value)}
          />
        </label>
        <div className="flex gap-2">
          <label className="flex flex-1 flex-col gap-1">
            <span className="text-secondary">{t('Branch')}</span>
            <input
              className={clsx(fieldClass, 'h-8')}
              value={branch}
              disabled={pending}
              placeholder="main"
              onChange={(event) => setBranch(event.target.value)}
            />
          </label>
          <label className="flex flex-[2] flex-col gap-1">
            <span className="text-secondary">{t('Folder')}</span>
            <input
              className={clsx(fieldClass, 'h-8')}
              value={folder}
              disabled={pending}
              placeholder={`skills/${name}`}
              onChange={(event) => setFolder(event.target.value)}
            />
          </label>
        </div>
        <p className="text-tertiary leading-relaxed">
          {t(
            'Public repositories only. Nothing in the skill changes now: when GitHub has a different version, you review the files before updating.',
          )}
        </p>
      </ModalBody>
    </Modal>
  )
}
