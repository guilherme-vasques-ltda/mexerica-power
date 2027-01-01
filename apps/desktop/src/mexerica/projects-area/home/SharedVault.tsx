// The Vault of a project other people see too: its settings open only beside a private project's Agent,
// so this page is reached from the groups page (MEP-3041).
import { ArrowLeft } from 'lucide-react'

import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'

import { VaultPanel } from './VaultPanel'
import './project-home.css'

export function SharedVault({
  teamId,
  project,
  onBack,
}: {
  teamId: string
  project: { id: string; name: string }
  onBack: () => void
}) {
  return (
    <div className="project-home">
      <section className="project-settings" aria-label={t('Vault')}>
        <header className="project-home-bar">
          <IconButton
            label={t('Back')}
            icon={<ArrowLeft aria-hidden className="rtl:rotate-180" />}
            onClick={onBack}
          />
          <div className="project-home-title">
            <h1>{t('Vault')}</h1>
            <p>{project.name}</p>
          </div>
        </header>
        <div className="project-settings-page">
          <div className="project-settings-body">
            <VaultPanel teamId={teamId} projectId={project.id} />
          </div>
        </div>
      </section>
    </div>
  )
}
