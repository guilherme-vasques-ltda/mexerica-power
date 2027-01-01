// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect } from 'react'

import { registerCanvas } from '../../activeCanvas'
import { Button } from '../../components/ui/button'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { VisualProject } from '../../views/VisualProject'

import { firstFrame } from './helpers'
import { Toolbar } from './Toolbar'
import { FLOAT } from './tools'
import { ZoomMenu } from './ZoomMenu'

import type { Design, DesignPage, DesignShapeKind, FramePreset } from '../schema'
import type { SaveState } from '../useDesignSync'
import type { Tool } from './tools'
import type { useCanvasPages } from './useCanvasPages'
import type { useDesignHistory } from './useDesignHistory'
import type { useReactFlow } from '@xyflow/react'
import type { Dispatch, SetStateAction } from 'react'

type Props = {
  canEdit: boolean
  onReview: (id: string) => void
  onAsk?: () => void
  selectedFrames: { id: string }[]
  design: Design
  page: DesignPage
  setDesign: Dispatch<SetStateAction<Design>>
  onRename?: (name: string) => void
  setPageId: (id: string) => void
  pages: ReturnType<typeof useCanvasPages>
  setRenamingPage: (id: string) => void
  setDeletingPage: (id: string) => void
  tool: Tool
  onTool: (tool: Tool) => void
  shape: DesignShapeKind
  setShape: (shape: DesignShapeKind) => void
  framePreset: FramePreset
  setFramePreset: (preset: FramePreset) => void
  inkColor: string
  setInkColor: (color: string) => void
  history: ReturnType<typeof useDesignHistory>
  saveState: SaveState
  retry: () => void
  flow: ReturnType<typeof useReactFlow>
  fitAll: () => void
  fitSelection: () => void
  hasSelection: boolean
  onPlay: () => void
}

/** The floating controls: the tool strip top-left, zoom and Play top-right. */
export function CanvasChrome(p: Props) {
  const target = p.selectedFrames[0] ?? firstFrame(p.page)
  const { isActive } = useWorkspaceTab()

  useLayoutEffect(() => {
    if (isActive)
      return registerCanvas(p.design.teamId, {
        kind: 'design',
        designId: p.design.id,
        pageId: p.page.id,
        selectedFrameIds: p.selectedFrames.map((f) => f.id),
      })
  }, [isActive, p.design.teamId, p.design.id, p.page.id, p.selectedFrames])

  return (
    <>
      <div className="absolute bottom-4 right-4 z-10 flex max-w-[90%] flex-wrap justify-end gap-2">
        {p.saveState === 'error' && (
          <div role="alert" className={FLOAT}>
            <span className="px-2 text-[13px] text-main">{t('Failed to save design')}</span>
            <Button size="sm" onClick={p.retry}>
              {t('Try again')}
            </Button>
          </div>
        )}
        {target && p.design.reviews && (
          <Button
            size="sm"
            variant="secondary"
            disabled={
              p.saveState === 'saving' || p.saveState === 'error' || p.selectedFrames.length > 1
            }
            onClick={() => p.onReview(target.id)}
          >
            {t('Review screen')}
          </Button>
        )}
        <VisualProject
          teamId={p.design.teamId}
          id={p.design.id}
          name={p.design.name}
          path="designs"
        />
        {p.onAsk && (
          <Button size="sm" onClick={p.onAsk}>
            {t('Ask Mexerica')}
          </Button>
        )}
      </div>

      <Toolbar
        canEdit={p.canEdit}
        name={p.design.name}
        onRename={(name) => {
          p.setDesign((d) => ({ ...d, name }))
          p.onRename?.(name)
        }}
        pages={p.design.pages}
        pageId={p.page.id}
        onSelectPage={p.setPageId}
        onMovePage={p.pages.movePage}
        onAddPage={p.pages.addPage}
        onRenamePage={p.setRenamingPage}
        onDuplicatePage={p.pages.duplicatePage}
        onDeletePage={p.setDeletingPage}
        tool={p.tool}
        onTool={p.onTool}
        shape={p.shape}
        onShape={p.setShape}
        framePreset={p.framePreset}
        onFramePreset={p.setFramePreset}
        inkColor={p.inkColor}
        onInkColor={p.setInkColor}
        canUndo={p.history.canUndo}
        canRedo={p.history.canRedo}
        onUndo={p.history.undo}
        onRedo={p.history.redo}
        saveState={p.saveState}
      />
      <ZoomMenu
        onZoomIn={() => void p.flow.zoomIn({ duration: 150 })}
        onZoomOut={() => void p.flow.zoomOut({ duration: 150 })}
        onZoomTo={(z) => void p.flow.zoomTo(z, { duration: 150 })}
        onFit={p.fitAll}
        onFitSelection={p.fitSelection}
        hasSelection={p.hasSelection}
        canPlay={Boolean(firstFrame(p.page))}
        onPlay={p.onPlay}
      />
    </>
  )
}
