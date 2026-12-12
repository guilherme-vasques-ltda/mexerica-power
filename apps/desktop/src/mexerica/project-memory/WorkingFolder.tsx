// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Folder } from 'lucide-react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { projectName } from '../../lib/taskProjects'

import type { MemoryProject } from './contract'

export function WorkingFolder({
  project,
  onChoose,
  onClose,
}: {
  project: MemoryProject
  onChoose: (path: string) => void
  onClose: () => void
}) {
  return (
    <Modal open onClose={onClose} title={t('Choose the working folder')} description={project.name}>
      <div className="space-y-1 px-4 pb-5">
        {project.folders.map((folder) => (
          <Button
            key={folder}
            variant="ghost"
            className="w-full justify-start h-12"
            onClick={() => onChoose(folder)}
          >
            <Folder className="size-4 shrink-0 text-secondary" />
            <span className="flex flex-col min-w-0 text-left">
              <span className="truncate">{projectName(folder)}</span>
              <span className="truncate text-xs text-tertiary" title={folder}>
                {folder}
              </span>
            </span>
          </Button>
        ))}
      </div>
    </Modal>
  )
}
