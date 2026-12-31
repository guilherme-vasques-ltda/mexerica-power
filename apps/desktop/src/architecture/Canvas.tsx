// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'

import { ReactFlow, Background, Controls, ConnectionMode, MarkerType } from '@xyflow/react'
import { useCallback, useLayoutEffect, useInsertionEffect, useRef, useState } from 'react'

import { registerCanvas } from '../activeCanvas'

import '@xyflow/react/dist/style.css'

import { useTeamRole } from '../hooks/useTeamRole'
import { useTheme } from '../hooks/useTheme'
import { DEFAULT_FIT_PADDING, reactFlowProps } from '../lib/reactFlow'

import { Canvas3D } from './canvas/Canvas3D'
import { buildFlowEdges, buildFlowNodes } from './canvas/graph'
import { snap } from './canvas/helpers'
import { Inspector } from './canvas/Inspector'
import { Toolbar, ViewTabs } from './canvas/Toolbar'
import { useDiagramSync } from './canvas/useDiagramSync'
import { useHistory } from './canvas/useHistory'
import { useIso3d } from './canvas/useIso3d'
import { useMutations } from './canvas/useMutations'
import { edgeTypes, nodeTypes } from './flowTypes'
import { mapWriteMode } from './mapProtocol'

import type { Snapshot } from './canvas/helpers'
import type { Diagram, DiagramView } from './schema'
import type { Edge, Node } from '@xyflow/react'

type Props = {
  task?: (prompt: string, options?: { draftTask?: boolean }) => void
  teamId: string
  initial: Diagram
  onRename?: (name: string) => void
  onAsk?: (request: string, send?: boolean) => void
  onCopy?: (diagram: Diagram) => void
  onOpenUrl?: (url: string) => void
}

export function DiagramCanvas(props: Props) {
  const { teamId, initial, onRename, onOpenUrl, onAsk, onCopy } = props
  const [diagram, setDiagram] = useState<Diagram>(initial)
  const [viewId, setViewId] = useState<string>(initial.views[0]?.id ?? '')
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const { resolved: colorMode } = useTheme()
  const [threeD, setThreeD] = useState(false)
  const [mode, setMode] = useState<'browse' | 'edit'>('browse')
  const { iso3d, setIso3d, iso3dRef, iso3dApi, isoPan } = useIso3d(threeD)

  const diagramRef = useRef(diagram)
  // A fresh parent callback must not re-trigger the rename effect (#185).
  const onRenameRef = useRef(onRename)

  // Commit-phase assignment — writing a ref during render is unsafe under
  // concurrent rendering, and the effects below only read it after commit.
  useInsertionEffect(() => {
    diagramRef.current = diagram
    onRenameRef.current = onRename
  })
  const dragSnap = useRef<Snapshot | null>(null)
  const [dragging, setDragging] = useState(false)

  const { past, future, setPast, setFuture, record, undo, redo } = useHistory(
    diagramRef,
    setDiagram,
  )
  const { saveState, retry } = useDiagramSync({
    setPast,
    setFuture,
    teamId,
    initial,
    diagram,
    setDiagram,
    diagramRef,
    onRenameRef,
    dragSnap,
  })

  const role = useTeamRole(teamId)
  // A Viewer only looks: the backend refuses their save.
  const canEdit = role !== undefined && role !== 'VIEWER'
  const readOnly = mapWriteMode(diagram) === 'read-only'
  const editing = canEdit && !readOnly && !threeD && mode === 'edit'
  const view: DiagramView | undefined =
    diagram.views.find((v) => v.id === viewId) ?? diagram.views[0]
  const selectedNode = editing ? (diagram.nodes.find((n) => n.id === selectedNodeId) ?? null) : null

  const { isActive } = useWorkspaceTab()

  useLayoutEffect(() => {
    if (isActive && view) {
      return registerCanvas(teamId, {
        kind: 'map',
        diagramId: diagram.id,
        viewId: view.id,
        nodeId: selectedNode?.id,
      })
    }
  }, [isActive, teamId, diagram.id, view, selectedNode?.id])

  // Only the parent decides whether a link belongs in-app or in the browser.
  const openNodeUrl = useCallback(
    (nodeId: string) => {
      const url = diagramRef.current.nodes.find((n) => n.id === nodeId)?.url?.trim()

      if (url) onOpenUrl?.(url)
    },
    [onOpenUrl],
  )

  const buildNodes = useCallback(
    (): Node[] =>
      buildFlowNodes({ nodes: diagram.nodes, view, selectedNodeId, editing, record, setDiagram }),
    [diagram.nodes, view, selectedNodeId, editing, record],
  )

  const buildEdges = useCallback(
    (): Edge[] => buildFlowEdges({ view, editing, record, setDiagram }),
    [view, record, editing],
  )

  const [rfNodes, setRfNodes] = useState<Node[]>([])
  const [rfEdges, setRfEdges] = useState<Edge[]>([])
  const rfNodesRef = useRef<Node[]>([])

  useInsertionEffect(() => {
    rfNodesRef.current = rfNodes
  })

  // Refresh between drags during render to avoid committing stale nodes.
  const [nodeSource, setNodeSource] = useState<(() => Node[]) | null>(null)
  const [edgeSource, setEdgeSource] = useState<(() => Edge[]) | null>(null)

  if (nodeSource !== buildNodes && !dragging) {
    setNodeSource(() => buildNodes)
    setRfNodes(buildNodes())
  }
  if (edgeSource !== buildEdges) {
    setEdgeSource(() => buildEdges)
    setRfEdges(buildEdges())
  }

  const {
    onNodesChange,
    onEdgesChange,
    onConnect,
    addNode,
    addView,
    inspectorDirty,
    updateNode,
    setNodeColor,
    deleteNode,
  } = useMutations({
    record,
    setDiagram,
    viewId: view?.id,
    selectedNodeId,
    setSelectedNodeId,
    setViewId,
    setRfNodes,
    setRfEdges,
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar
        onAsk={canEdit && !readOnly ? onAsk : undefined}
        onCopy={canEdit && !readOnly ? onCopy : undefined}
        retry={retry}
        diagram={diagram}
        canEdit={canEdit}
        editing={editing}
        readOnly={readOnly}
        threeD={threeD}
        mode={mode}
        saveState={saveState}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onNameChange={(name) => {
          if (readOnly) return
          setDiagram((d) => ({ ...d, name }))
          onRename?.(name)
        }}
        onUndo={undo}
        onRedo={redo}
        onAddNode={addNode}
        onSetMode={(m) => {
          setMode(m)
          if (m === 'browse') setSelectedNodeId(null)
        }}
        onSetThreeD={setThreeD}
      />

      <ViewTabs
        task={props.task}
        saved={saveState === 'idle' || saveState === 'saved'}
        diagram={diagram}
        view={view}
        editing={editing}
        onSelectView={setViewId}
        onAddView={addView}
        record={record}
        setDiagram={setDiagram}
      />

      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {threeD ? (
          // 3D = the exact same 2D scene, tilted into an isometric angle. Same
          // node/edge/group components, just read-only and CSS-rotated.
          <Canvas3D
            rfNodes={rfNodes}
            rfEdges={rfEdges}
            colorMode={colorMode}
            iso3d={iso3d}
            setIso3d={setIso3d}
            iso3dRef={iso3dRef}
            iso3dApiRef={iso3dApi}
            isoPanRef={isoPan}
            openNodeUrl={openNodeUrl}
          />
        ) : (
          <>
            <div style={{ flex: 1, minWidth: 0, background: 'rgb(var(--color-background-base))' }}>
              <ReactFlow
                nodes={rfNodes}
                edges={rfEdges}
                {...reactFlowProps(colorMode)}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={editing ? onConnect : undefined}
                onNodeDragStart={() => {
                  setDragging(true)
                  dragSnap.current = snap(diagramRef.current)
                }}
                onNodeDragStop={() => {
                  setDragging(false)
                  // Commit the final positions from ReactFlow's state into `diagram`.
                  const posById = new Map(rfNodesRef.current.map((n) => [n.id, n.position]))

                  if (dragSnap.current) {
                    const s = dragSnap.current

                    setPast((p) => [...p, s].slice(-50))
                    setFuture([])
                    dragSnap.current = null
                  }
                  setDiagram((d) => ({
                    ...d,
                    nodes: d.nodes.map((n) => {
                      const p = posById.get(n.id)

                      return p ? { ...n, position: { x: p.x, y: p.y } } : n
                    }),
                  }))
                }}
                nodesDraggable={editing}
                nodesConnectable={editing}
                elementsSelectable={editing}
                onNodeClick={(_e, n) => (editing ? setSelectedNodeId(n.id) : openNodeUrl(n.id))}
                onNodeDoubleClick={(_e, n) => openNodeUrl(n.id)}
                onPaneClick={() => setSelectedNodeId(null)}
                defaultEdgeOptions={{
                  type: 'floating',
                  style: { stroke: 'rgb(var(--color-text-tertiary))' },
                  markerEnd: {
                    type: MarkerType.ArrowClosed,
                    width: 14,
                    height: 14,
                    color: 'rgb(var(--color-text-tertiary))',
                  },
                }}
                connectionMode={ConnectionMode.Loose}
                snapToGrid
                snapGrid={[16, 16]}
                panOnScroll
                zoomOnScroll={false}
                zoomOnPinch
                deleteKeyCode={editing ? ['Backspace', 'Delete'] : []}
                fitView
                fitViewOptions={{ padding: DEFAULT_FIT_PADDING }}
                proOptions={{ hideAttribution: true }}
              >
                <Background color="rgb(var(--color-border))" gap={18} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>

            {selectedNode ? (
              <Inspector
                node={selectedNode}
                view={view}
                inspectorDirtyRef={inspectorDirty}
                updateNode={updateNode}
                setNodeColor={setNodeColor}
                deleteNode={deleteNode}
              />
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
