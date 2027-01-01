// A project's settings over its chat: everything about the project that is not its work.
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'
import { useCapability } from '../../projects/queries'

import { ContextPanel } from './ContextPanel'
import { GeneralPanel } from './GeneralPanel'
import { LibraryPanel } from './LibraryPanel'
import { MembersPanel } from './MembersPanel'
import { SECTIONS, sectionOf } from './sections'
import { useProjectEdits } from './useProjectEdits'
import { VaultPanel } from './VaultPanel'
import { WikiPanel } from './WikiPanel'

import type { ProjectBot } from '../../../../shared/mexerica/project-home'
import type { ServerProject } from '../../projects/contract'
import type { SettingsPlace } from './address'
import type { ReactNode, Ref } from 'react'

export function ProjectSettings({
  teamId,
  project,
  bot,
  place,
  hidden,
  actions,
  backRef,
  onGo,
  onBack,
  onGroups,
  onRemoved,
  onOpenConversation,
}: {
  teamId: string
  project: ServerProject
  bot: ProjectBot | undefined
  place: SettingsPlace
  /** Kept behind the chat with what was being written. */
  hidden: boolean
  actions?: ReactNode
  backRef: Ref<HTMLButtonElement>
  onGo: (place: SettingsPlace) => void
  onBack: () => void
  onGroups: () => void
  onRemoved: () => void
  onOpenConversation: (sessionId: string) => void
}) {
  const editing = useProjectEdits(teamId, project)
  const hasVault = useCapability(teamId, 'vault')
  const asked = sectionOf(place)
  // An address kept from a server that had it.
  const section = asked === 'vault' && !hasVault ? 'general' : asked
  // Once open, these stay behind the others with what is being written in them.
  const [context, keepContext] = useState<SettingsPlace & { screen: 'context' }>()
  const [wiki, keepWiki] = useState(false)

  if (place.screen === 'context') {
    if (section === 'wiki') {
      if (!wiki) keepWiki(true)
    } else if (context?.tab !== place.tab || context.ruleId !== place.ruleId) keepContext(place)
  }

  return (
    <section className="project-settings" aria-label={t('Project settings')} hidden={hidden}>
      <header className="project-home-bar">
        <IconButton
          ref={backRef}
          label={t('Back to the conversation')}
          icon={<ArrowLeft aria-hidden className="rtl:rotate-180" />}
          onClick={onBack}
        />
        <div className="project-home-title">
          <h1>{t('Project settings')}</h1>
          <p>{project.name}</p>
        </div>
      </header>
      <div className="project-settings-page">
        <nav aria-label={t('Project settings')}>
          {SECTIONS.filter(({ id }) => id !== 'vault' || hasVault).map(
            ({ id, Icon, label, place: first }) => (
              <button
                key={id}
                type="button"
                aria-current={section === id ? 'page' : undefined}
                onClick={() =>
                  onGo(id === 'context' && section !== id && context ? context : first)
                }
              >
                <Icon aria-hidden className="size-4 shrink-0" />
                <span>{label()}</span>
              </button>
            ),
          )}
        </nav>
        <div className="project-settings-body">
          <h2>{SECTIONS.find(({ id }) => id === section)?.label()}</h2>
          {section === 'general' && (
            <GeneralPanel
              teamId={teamId}
              project={project}
              editing={editing}
              actions={actions}
              onGroups={onGroups}
              onRemoved={onRemoved}
            />
          )}
          {context && (
            <div hidden={section !== 'context'}>
              <ContextPanel
                teamId={teamId}
                project={project}
                ruleId={context.ruleId}
                editing={editing}
                onRule={(ruleId) =>
                  onGo({ screen: 'context', tab: 'rules', ...(ruleId ? { ruleId } : {}) })
                }
              />
            </div>
          )}
          {section === 'library' && (
            <LibraryPanel teamId={teamId} project={project} editing={editing} />
          )}
          {section === 'vault' && <VaultPanel teamId={teamId} projectId={project.id} />}
          {section === 'members' && (
            <MembersPanel
              teamId={teamId}
              project={project}
              bot={bot}
              onOpenConversation={onOpenConversation}
              onChangeWhoSees={() => onGo({ screen: 'settings' })}
            />
          )}
          {wiki && (
            <div hidden={section !== 'wiki'}>
              <WikiPanel teamId={teamId} projectId={project.id} />
            </div>
          )}
          {editing.dirty && (
            <div role="group" aria-label={t('Unsaved changes')} className="project-settings-save">
              <span>{t('Unsaved changes')}</span>
              <Button size="sm" variant="ghost" disabled={editing.saving} onClick={editing.discard}>
                {t('Discard changes')}
              </Button>
              <Button size="sm" disabled={editing.saving || !editing.valid} onClick={editing.save}>
                {t('Save')}
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
