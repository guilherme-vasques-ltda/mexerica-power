// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { AlertCircle } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'

import { ContextMenu } from '../components/ContextMenu'
import { Table } from '../components/Table'
import { useToolbarSlot } from '../hooks/useToolbarControls'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'

import { GithubSkillActions } from './skills/GithubSkillActions'
import { LocalSkillImport } from './skills/LocalSkillImport'
import { SkillDetailPane } from './skills/SkillDetailPane'
import { useSkillActions } from './skills/useSkillActions'
import { useSkillMenu } from './skills/useSkillMenu'
import { useTeamSkills } from './skills/useTeamSkills'
import { useSkillLinkParts } from '../mexerica/skill-links/skillLinkParts'
import { skillScopeFor } from '../mexerica/skill-scope'
import { useSkillApproval } from '../mexerica/skill-approval/useSkillApproval'
import { CreateTeamSkill } from '../mexerica/team-skills/CreateTeamSkill'
import { TeamSkillsEmpty } from '../mexerica/team-skills/TeamSkillsEmpty'

import type { SkillScope, TeamSkillSummary } from '../api'
import type { TeamSkillDraftOptions } from '../mexerica/team-skills/CreateTeamSkill'

const SCOPES: { scope: SkillScope; label: string; title: string }[] = [
  { scope: 'team', label: t('Team'), title: t('Skills shared with everyone in this team') },
  {
    scope: 'personal',
    label: t('Personal'),
    title: t(
      'Your own skills in this team. Claude Code runtimes load them on your turns in your own Bots and tasks.',
    ),
  },
]

type Props = {
  teamId: string
  currentUserId: string
  filter?: string
  onCount?: (n: number) => void
  /** Open an editable request in the current team's composer. */
  onOpenAgentChat?: (prompt: string, options: TeamSkillDraftOptions) => void
  /** Mexerica: the new skill approval page opened or closed, so the frame hides its search. */
  onApprovalOpenChange?: (open: boolean) => void
}

export function TeamSkillsView({
  teamId,
  currentUserId,
  filter = '',
  onCount,
  onOpenAgentChat,
  onApprovalOpenChange,
}: Props) {
  const [scope, setScope] = useState<SkillScope>(() => skillScopeFor(filter))
  const list = useTeamSkills({
    teamId,
    scope,
    currentUserId,
    filter,
    onCount,
  })
  const {
    state,
    members,
    selectedName,
    setSelectedName,
    skillMd,
    setSkillMd,
    skillFiles,
    setSkillFiles,
    skillHistory,
    setSkillHistory,
    detailLoading,
    setDetailLoading,
    uploadKey,
    setUploadKey,
    uploading,
    setUploading,
    menu,
    setMenu,
    detailRequestRef,
    fileInputRef,
    canEdit,
    canDelete,
    canPromote,
    teamNames,
    reloadWithSkeleton,
    rows,
    selectedSkill,
  } = list
  const { loadSkillDetail, reloadDetailForName, deleteObject, deleteSkill, uploadFile } =
    useSkillActions({
      teamId,
      scope,
      filter,
      state,
      canEdit,
      canDelete,
      selectedName,
      setSelectedName,
      setSkillMd,
      setSkillFiles,
      setSkillHistory,
      setDetailLoading,
      uploadKey,
      setUploadKey,
      setUploading,
      detailRequestRef,
      fileInputRef,
      reloadWithSkeleton,
    })
  const menuItems = useSkillMenu({
    teamId,
    scope,
    menu,
    canDelete,
    canPromote,
    deleteSkill,
    onPromoted: () => reloadWithSkeleton().then(() => {}),
  })

  // Drop the slot in the states below that render no list, so the controls row
  // never lingers as an empty band.
  const { isActive } = useWorkspaceTab()
  const importSlot = useToolbarSlot('right', isActive && state.kind !== 'error')
  // Reloads the list, then the given skill's pane, so its details match the new contents.
  const linkParts = useSkillLinkParts(
    teamId,
    scope,
    { canEdit, canDelete },
    (name) => void reloadWithSkeleton().then((manifest) => reloadDetailForName(name, manifest)),
  )
  const showSkill = linkParts.show
  const approval = useSkillApproval(teamId, scope === 'team', members, {
    changed: () => showSkill(null),
    view: showSkill,
    openChange: onApprovalOpenChange,
  })

  if (state.kind === 'error') {
    if (state.unconfigured) {
      return <TeamSkillsEmpty scope={scope} unconfigured />
    }

    return (
      <div className="px-6 py-8 flex items-start gap-2 text-[12px] text-status-danger">
        <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" strokeWidth={1.8} />
        <span>{t('Failed to load skills: {message}', { message: state.message })}</span>
      </div>
    )
  }

  if (approval.page) return approval.page

  return (
    <div className="flex-1 flex min-h-0">
      {importSlot &&
        createPortal(
          <>
            {/* The same pills as the Audit log's filters: on the bare toolbar, so the
                selected one's fill is the only fill and reads as selected. */}
            <div className="flex items-center gap-1">
              {SCOPES.map((option) => (
                <button
                  key={option.scope}
                  type="button"
                  aria-pressed={scope === option.scope}
                  title={option.title}
                  onClick={() => setScope(option.scope)}
                  className={clsx(
                    'rounded-full px-2.5 py-1 text-[12px] transition-colors',
                    scope === option.scope
                      ? 'bg-surface-sunken text-main'
                      : 'text-tertiary hover:text-secondary',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <GithubSkillActions
              teamId={teamId}
              scope={scope}
              disabled={!canEdit}
              openSkill={selectedName}
              onChanged={showSkill}
            />
            {approval.button}
            {scope === 'team' && canEdit && approval.canCreate && onOpenAgentChat && (
              <CreateTeamSkill
                key={`${teamId}:${currentUserId}`}
                teamId={teamId}
                userId={currentUserId}
                onOpenDraft={onOpenAgentChat}
              />
            )}
            <LocalSkillImport
              teamId={teamId}
              scope={scope}
              disabled={!canEdit}
              // Open the one imported skill; several just refresh the list.
              onImported={(names) => showSkill(names.length === 1 ? (names[0] ?? null) : null)}
            />
          </>,
          importSlot,
        )}
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />
      )}
      <div
        className={clsx(
          'flex flex-col min-h-0',
          selectedSkill ? 'flex-1 min-w-0 border-r border-line-control/60' : 'flex-1 min-w-0',
        )}
      >
        {state.kind === 'ready' && rows.length === 0 && !filter.trim() ? (
          <TeamSkillsEmpty scope={scope} />
        ) : (
          <Table<TeamSkillSummary>
            loading={state.kind === 'loading'}
            rows={rows}
            rowKey={(row) => row.name}
            selectedKey={selectedName}
            onPrimaryAction={(row) => void loadSkillDetail(row)}
            onRowContextMenu={(row, event) =>
              canDelete ? setMenu({ skill: row, x: event.clientX, y: event.clientY }) : undefined
            }
            storageKey="team-skills"
            empty={t('No skills match your search.')}
            columns={approval.columns(
              linkParts.columns(scope === 'personal' ? teamNames : undefined),
            )}
          />
        )}
      </div>
      {selectedSkill && (
        <SkillDetailPane
          teamId={teamId}
          skill={selectedSkill}
          scope={scope}
          files={skillFiles}
          history={skillHistory}
          members={members}
          skillMd={skillMd}
          loading={detailLoading}
          uploadKey={uploadKey}
          onUploadKeyChange={setUploadKey}
          uploading={uploading}
          canEdit={canEdit}
          canDelete={canDelete}
          fileInputRef={fileInputRef}
          onUploadFile={(file) => void uploadFile(file)}
          onDeleteFile={(key) => void deleteObject(key)}
          onDeleteSkill={() => void deleteSkill(selectedSkill)}
          extra={linkParts.pane(selectedSkill.name)}
          onClose={() => {
            setSelectedName(null)
            setSkillMd(null)
            setSkillFiles([])
            setSkillHistory(null)
          }}
        />
      )}
    </div>
  )
}
