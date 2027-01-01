// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  Plus as PlusIcon,
  RotateCcw as RotateCcwIcon,
  RotateCw as RotateCwIcon,
  Check as CheckIcon,
  LoaderCircle as LoaderCircleIcon,
} from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { UiIcon } from '../../components/ui/ui-icon'
import { AskAgentDialog } from '../../design/canvas/dialogs'
import { t } from '../../i18n'
import { VisualProject } from '../../views/VisualProject'

import { PRIMARY } from './helpers'
import { MapDetails } from './MapDetails'
import { btn, segBtn, segGroup, tab } from './styles'

import type { Diagram, DiagramView } from '../schema'
import type { Dispatch, SetStateAction } from 'react'

type ToolbarProps = {
  diagram: Diagram
  canEdit: boolean
  editing: boolean
  readOnly: boolean
  threeD: boolean
  mode: 'browse' | 'edit'
  saveState: 'idle' | 'saving' | 'saved' | 'error'
  onAsk?: (request: string, send?: boolean) => void
  onCopy?: (diagram: Diagram) => void
  retry: () => void
  canUndo: boolean
  canRedo: boolean
  onNameChange: (name: string) => void
  onUndo: () => void
  onRedo: () => void
  onAddNode: (group?: boolean) => void
  onSetMode: (m: 'browse' | 'edit') => void
  onSetThreeD: (threeD: boolean) => void
}

export function Toolbar({
  diagram,
  canEdit,
  editing,
  readOnly,
  threeD,
  mode,
  saveState,
  onAsk,
  onCopy,
  retry,
  canUndo,
  canRedo,
  onNameChange,
  onUndo,
  onRedo,
  onAddNode,
  onSetMode,
  onSetThreeD,
}: ToolbarProps) {
  const [asking, setAsking] = useState(false)

  return (
    <>
      {asking && (
        <AskAgentDialog
          screens={[]}
          mapName={diagram.name}
          onClose={() => setAsking(false)}
          onSend={(request, send) => {
            setAsking(false)
            onAsk?.(request, send)
          }}
        />
      )}
      {saveState === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 p-2 text-sm text-main">
          {t('Failed to save diagram')}
          <Button size="sm" onClick={retry}>
            {t('Try again')}
          </Button>
          {onCopy && (
            <Button size="sm" variant="secondary" onClick={() => onCopy(diagram)}>
              {t('Save a copy')}
            </Button>
          )}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '8px 12px',
          borderBottom: '0.5px solid rgb(var(--color-border))',
        }}
        className="flex-wrap text-tertiary"
      >
        <input
          value={diagram.name}
          readOnly={!canEdit || readOnly}
          onChange={(e) => onNameChange(e.target.value)}
          className="rounded focus:ring-1 focus:ring-line-focus"
          style={{
            fontSize: 14,
            fontWeight: 500,
            border: 'none',
            background: 'transparent',
            outline: 'none',
            minWidth: 120,
            color: 'rgb(var(--color-text-base))',
          }}
        />
        <div style={{ flex: 1 }} />
        <VisualProject
          teamId={diagram.teamId}
          id={diagram.id}
          name={diagram.name}
          path="architecture"
        />
        {onAsk && (
          <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>
            {t('Ask Mexerica')}
          </Button>
        )}
        {editing && (
          <>
            <button onClick={onUndo} disabled={!canUndo} title={t('Undo')} style={btn}>
              <UiIcon size={16} icon={RotateCcwIcon} className="w-4 h-4" />
            </button>
            <button onClick={onRedo} disabled={!canRedo} title={t('Redo')} style={btn}>
              <UiIcon size={16} icon={RotateCwIcon} className="w-4 h-4" />
            </button>
            <button
              onClick={() => onAddNode()}
              style={{ ...btn, width: 'auto', padding: '5px 10px', gap: 6 }}
            >
              <UiIcon size={16} icon={PlusIcon} className="w-4 h-4" /> {t('Step')}
            </button>
            <Button size="sm" variant="secondary" onClick={() => onAddNode(true)}>
              + {t('Group')}
            </Button>
          </>
        )}
        {/* Browse / Edit — editing only exists in 2D. */}
        {canEdit && !threeD && !readOnly && (
          <div style={segGroup}>
            {(['browse', 'edit'] as const).map((m) => (
              <button key={m} onClick={() => onSetMode(m)} style={segBtn(mode === m)}>
                {m === 'browse' ? t('Browse') : t('Edit')}
              </button>
            ))}
          </div>
        )}
        {readOnly && (
          <span role="status">{t('Update the server to edit maps. Maps are read-only.')}</span>
        )}
        <div style={segGroup}>
          {(['2D', '3D'] as const).map((m) => (
            <button
              key={m}
              onClick={() => onSetThreeD(m === '3D')}
              style={segBtn((m === '3D') === threeD)}
            >
              {m}
            </button>
          ))}
        </div>
        <span
          style={{
            fontSize: 12,
            minWidth: 56,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          {saveState === 'saving' && (
            <UiIcon size={14} icon={LoaderCircleIcon} spin className="w-3.5 h-3.5" />
          )}
          {saveState === 'saved' && <UiIcon size={14} icon={CheckIcon} className="w-3.5 h-3.5" />}
          {saveState === 'saving' ? t('Saving…') : saveState === 'saved' ? t('Saved') : ''}
        </span>
      </div>
    </>
  )
}

type ViewTabsProps = {
  task?: (prompt: string, options?: { draftTask?: boolean }) => void
  saved: boolean
  diagram: Diagram
  view: DiagramView | undefined
  record: () => void
  setDiagram: Dispatch<SetStateAction<Diagram>>
  editing: boolean
  onSelectView: (id: string) => void
  onAddView: () => void
}

export function ViewTabs({
  task,
  saved,
  diagram,
  view,
  record,
  setDiagram,
  editing,
  onSelectView,
  onAddView,
}: ViewTabsProps) {
  const activeViewId = view?.id

  return (
    <div
      style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '6px 12px' }}
      className="flex-wrap text-tertiary"
    >
      {view && (
        <MapDetails
          task={task}
          saved={saved}
          diagram={diagram}
          view={view}
          record={record}
          setDiagram={setDiagram}
          editing={editing}
          select={onSelectView}
        />
      )}
      {diagram.views.map((v: DiagramView) => (
        <button
          key={v.id}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            onSelectView(v.id)
          }}
          onClick={(event) => {
            // Keyboard only — pointer presses already fired at pointerdown.
            if (event.detail !== 0) return
            onSelectView(v.id)
          }}
          style={{
            ...tab,
            fontWeight: v.id === activeViewId ? 500 : 400,
            borderBottom: v.id === activeViewId ? `2px solid ${PRIMARY}` : '2px solid transparent',
          }}
        >
          {v.name}
        </button>
      ))}
      {editing && (
        <button onClick={onAddView} title={t('New view')} style={{ ...tab, opacity: 0.7 }}>
          <UiIcon size={16} icon={PlusIcon} className="w-4 h-4" />
        </button>
      )}
    </div>
  )
}
