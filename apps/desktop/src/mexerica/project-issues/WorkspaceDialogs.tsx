// The lists and dialogs the linked screen opens over itself.
import { t } from '../../i18n'

import { CreateDialog } from './CreateDialog'
import { LinkDialog } from './LinkDialog'
import { Picker } from './Picker'
import { SettingsDialog } from './SettingsDialog'
import { ShortcutsDialog } from './ShortcutsDialog'

import type { IssueMeta, LinkState } from '../../../shared/mexerica/project-issues/model'
import type { useIssueChange } from './actions'
import type { CreateStart } from './CreateDialog'
import type { ProjectIssuesProps } from './ProjectIssues'
import type { Where } from './queries'
import type { usePickers } from './usePickers'

export type WorkspaceDialog = 'settings' | 'link' | 'keys' | { create: CreateStart } | undefined

export function WorkspaceDialogs({
  at,
  state,
  props,
  name,
  dialog,
  setDialog,
  pickers,
  change,
  meta,
  onConsent,
  onCreateConsent,
}: {
  at: Where
  state: Extract<LinkState, { access: 'ok' }>
  props: ProjectIssuesProps
  name: string
  dialog: WorkspaceDialog
  setDialog: (dialog: WorkspaceDialog) => void
  pickers: ReturnType<typeof usePickers>
  change: ReturnType<typeof useIssueChange>
  meta: IssueMeta | undefined
  onConsent: (allowed: boolean) => void
  onCreateConsent: (allowed: boolean) => void
}) {
  return (
    <>
      {pickers.open && (
        <Picker key={pickers.open.label} {...pickers.open} onClose={pickers.close} />
      )}
      {dialog === 'keys' && <ShortcutsDialog onClose={() => setDialog(undefined)} />}
      {dialog === 'settings' && (
        <SettingsDialog
          state={state}
          name={name}
          saving={change.isPending}
          onSync={(sync) =>
            change.mutate({
              op: {
                kind: 'projectIssueSaveSync',
                projectId: at.projectId,
                sync,
                expectedRevision: state.link.revision,
              },
              failed: t('Could not save'),
            })
          }
          onConsent={onConsent}
          onCreateConsent={onCreateConsent}
          onChange={() => setDialog('link')}
          onUnlink={() =>
            change.mutate(
              {
                op: { kind: 'projectIssueUnlink', projectId: at.projectId },
                failed: t('Could not unlink'),
              },
              {
                onSuccess: () => setDialog(undefined),
              },
            )
          }
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog === 'link' && (
        <LinkDialog
          at={at}
          current={state.link}
          onClose={() => setDialog(undefined)}
          onConnect={props.onConnectLinear}
        />
      )}
      {typeof dialog === 'object' && meta && (
        <CreateDialog
          at={at}
          teams={meta.teams}
          projects={pickers.projects}
          fixedProject={state.link.kind === 'project'}
          start={dialog.create}
          onClose={() => setDialog(undefined)}
        />
      )}
    </>
  )
}
