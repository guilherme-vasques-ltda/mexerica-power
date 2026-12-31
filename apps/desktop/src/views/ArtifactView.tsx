// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppWindow, ChartColumn, FileCode2, FileText, Image, Shapes } from 'lucide-react'
import { useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { PageMeta } from '../app/pageMeta'
import { api } from '../api'
import { AddToDesignDialog } from '../components/agent/artifacts/AddToDesignDialog'
import { saveToBoards } from '../components/agent/artifacts/artifactActions'
import { usePaneWidth } from '../mexerica/reports/usePaneWidth'
import { ReportPage } from '../mexerica/reports/ReportPage'
import { useReportMode } from '../mexerica/reports/useReportMode'
import type { ReportMode } from '../mexerica/reports/useReportMode'
import { artifactSourceLanguage, fencedSource } from '../components/agent/artifacts/artifactPayload'
import { ArtifactToolbar } from '../components/agent/artifacts/ArtifactToolbar'
import { FilePreviewFrame } from '../components/agent/artifacts/FilePreviewFrame'
import { toolbarDensity } from '../components/agent/artifacts/toolbarDensity'
import {
  useArtifactLine,
  usePickedArtifactVersion,
} from '../components/agent/artifacts/useSessionArtifacts'
import { tryParseChartPayload } from '../components/agent/chartPayload'
import { MessageResponse } from '../components/agent/MessageResponse'
import { composerDraftKey } from '../components/agent/panel/composerDrafts'
import { agentArtifactUrl } from '../components/agent/sessionUrl'
import { SelectionCiteToolbar } from '../mexerica/citations/SelectionCiteToolbar'
import { ChartPlot } from '../components/ChartPlot'
import { EmptyState } from '../components/EmptyState'
import { useTeamRole } from '../hooks/useTeamRole'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'
import {
  isFilePreviewId,
  readFilePreview,
  readSpreadsheetPreview,
  readPdfPreview,
  subscribeFilePreviews,
} from '../lib/filePreviews'
import { ARTIFACT_PAGE, pickArtifactVersion } from '../lib/sessionArtifacts'
import { MarkdownArtifact } from '../mexerica/minimap/MarkdownArtifact'
import { SvgFrame } from '../mexerica/svg-frame/SvgFrame'
import { useUndrawable } from '../mexerica/svg-frame/useUndrawable'

import { PdfView } from './PdfView'
import { SpreadsheetView } from './SpreadsheetView'

import type { ArtifactKind, ArtifactVersion } from '../components/agent/artifacts/artifactPayload'
import type { ArtifactViewMode } from '../components/agent/artifacts/ArtifactToolbar'
import type { LucideIcon } from 'lucide-react'

const KIND_ICONS: Record<ArtifactKind, LucideIcon> = {
  html: AppWindow,
  markdown: FileText,
  svg: Image,
  code: FileCode2,
  chart: ChartColumn,
}

const MAX_ERRORS = 5

/** Errors a version's page reported, by version number (see sessionArtifacts on call ids). */
type FrameErrors = { version: number; messages: string[] }

/** An artifact the agent showed in this tab's chat, in the dock beside it. */
export function ArtifactView({
  teamId,
  artifactId,
  onAskAgent,
  onOpenDesign,
}: {
  teamId: string
  artifactId: string
  onAskAgent: (prompt: string) => void
  /** Open a design this page was just added to. */
  onOpenDesign?: (designId: string) => void
}) {
  const { conversationId, isActive } = useWorkspaceTab()
  const sessionLine = useArtifactLine(conversationId, artifactId)
  // An HTML or Markdown file opened from its card is held apart from the chat's artifacts.
  const file = useSyncExternalStore(subscribeFilePreviews, () => readFilePreview(artifactId))
  const pdf = useSyncExternalStore(subscribeFilePreviews, () => readPdfPreview(artifactId))
  const spreadsheet = useSyncExternalStore(subscribeFilePreviews, () =>
    readSpreadsheetPreview(artifactId),
  )
  const line = useMemo(() => (file ? [file] : sessionLine), [file, sessionLine])
  const picked = usePickedArtifactVersion(conversationId, artifactId)
  const current = line.find((entry) => entry.version === picked) ?? line.at(-1)
  const [view, setView] = useState<ArtifactViewMode>('preview')
  const link =
    current && conversationId && !file
      ? agentArtifactUrl(teamId, conversationId, artifactId, current.version)
      : null
  const report = useReportMode(conversationId, file ? undefined : current, picked, setView)
  const [errors, setErrors] = useState<FrameErrors | null>(null)
  const [addingToDesign, setAddingToDesign] = useState(false)
  const role = useTeamRole(teamId)
  // Adding to a design writes it, which the backend refuses a Viewer.
  const canEdit = role !== undefined && role !== 'VIEWER'
  const Icon = current ? KIND_ICONS[current.kind] : Shapes
  const [pane, width] = usePaneWidth()
  const { undrawable, onStuck } = useUndrawable(current?.kind ?? 'code', current?.content ?? '')
  const codeOnly = current?.kind === 'code' || undrawable

  const recordError = (version: number, message: string) => {
    setErrors((before) => {
      const messages = before?.version === version ? before.messages : []

      if (messages.includes(message) || messages.length >= MAX_ERRORS) return before

      return { version, messages: [...messages, message] }
    })
  }

  if (spreadsheet && !file)
    return (
      <PageMeta
        pageKey={ARTIFACT_PAGE}
        title={spreadsheet.title}
        icon={<FileText className="h-3.5 w-3.5" />}
        iconKey="xlsx"
      >
        <SpreadsheetView key={artifactId} source={spreadsheet.source} name={spreadsheet.title} />
      </PageMeta>
    )

  if (pdf && !file) return <PdfView key={artifactId} source={pdf.source} name={pdf.title} />

  return (
    <PageMeta
      pageKey={ARTIFACT_PAGE}
      title={current?.title ?? t('Artifact')}
      icon={<Icon className="h-3.5 w-3.5" />}
      iconKey={current?.kind ?? 'none'}
    >
      {current ? (
        <div ref={pane} data-private-area="" className="@container flex min-h-0 flex-1 flex-col">
          <ArtifactToolbar
            report={report}
            active={isActive}
            density={toolbarDensity(width)}
            line={line}
            current={current}
            codeOnly={codeOnly}
            view={view}
            errors={errors?.version === current.version ? errors.messages : []}
            link={link}
            onView={setView}
            onStep={(next) => {
              if (!conversationId) return
              pickArtifactVersion(
                conversationId,
                artifactId,
                next === line.at(-1) ? null : next.version,
              )
            }}
            onAskAgent={onAskAgent}
            // A design runs its screens' scripts; a file's preview never does.
            onAddToDesign={
              canEdit && onOpenDesign && !file ? () => setAddingToDesign(true) : undefined
            }
            onSaveToBoards={
              file ? undefined : () => void saveToBoards(api.boardsCreate, teamId, current)
            }
          />
          {onOpenDesign && addingToDesign && !file && (
            <AddToDesignDialog
              teamId={teamId}
              version={current}
              sessionId={conversationId ?? null}
              onClose={() => setAddingToDesign(false)}
              onAdded={(design) => onOpenDesign(design.id)}
            />
          )}
          <ArtifactBody
            teamId={teamId}
            draftKey={conversationId ? composerDraftKey(teamId, conversationId) : undefined}
            version={current}
            report={report}
            view={report?.pdf ? 'preview' : codeOnly ? 'source' : view}
            onStuck={onStuck}
            locked={Boolean(file)}
            onError={(message) => recordError(current.version, message)}
          />
        </div>
      ) : (
        <EmptyState
          icon={Shapes}
          title={isFilePreviewId(artifactId) ? t('Preview not loaded') : t('Artifact not loaded')}
          description={
            isFilePreviewId(artifactId)
              ? t('Open it again from its file card in the chat.')
              : t(
                  'Open it from its card in the chat. Cards further up load once you scroll back to them.',
                )
          }
        />
      )}
    </PageMeta>
  )
}

function ArtifactBody({
  teamId,
  draftKey,
  version,
  view,
  locked,
  report,
  onError,
  onStuck,
}: {
  /** Resolves the files a document shows (`_reply-images` links) with the viewer's credentials. */
  teamId: string
  draftKey?: string
  version: ArtifactVersion
  view: ArtifactViewMode
  /** A file, not an artifact: drawn in the locked frame, never run. */
  locked: boolean
  report: ReportMode | null
  onError: (message: string) => void
  onStuck: () => void
}) {
  const citeRef = useRef<HTMLElement | null>(null)

  if (view === 'source') {
    return (
      <div
        ref={(el) => {
          citeRef.current = el
        }}
        className="min-h-0 flex-1 overflow-auto scrollbar-thin px-2 py-2 @[480px]:px-4 @[480px]:py-3"
      >
        <MessageResponse>
          {fencedSource(version.content, artifactSourceLanguage(version))}
        </MessageResponse>
        <SelectionCiteToolbar
          rootRef={citeRef}
          draftKey={draftKey}
          target={{ kind: 'file', filePath: version.title, sourceText: version.content }}
        />
      </div>
    )
  }
  if (version.kind === 'html' && locked) {
    return (
      <div className="flex min-h-0 flex-1">
        <FilePreviewFrame
          html={version.content}
          title={version.title}
          className="h-full w-full"
          onStuck={onStuck}
        />
      </div>
    )
  }
  if (version.kind === 'html') {
    return (
      <ReportPage
        key={JSON.stringify([teamId, draftKey, version.artifactId, version.version])}
        version={version}
        teamId={teamId}
        report={report}
        onError={onError}
      />
    )
  }
  if (version.kind === 'chart') {
    const chart = tryParseChartPayload(JSON.parse(version.content))

    return (
      chart && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 bg-main p-4 @[480px]:p-8">
          {chart.description && <p className="text-[13px] text-secondary">{chart.description}</p>}
          <ChartPlot payload={chart} fill className="min-h-0 flex-1" />
        </div>
      )
    )
  }
  if (version.kind === 'svg') {
    return (
      <div className="flex min-h-0 flex-1 bg-white p-4 @[480px]:p-8">
        <SvgFrame
          svg={version.content}
          title={version.title}
          className="h-full w-full"
          onStuck={onStuck}
        />
      </div>
    )
  }

  return (
    <MarkdownArtifact teamId={teamId} draftKey={draftKey} version={version} attachment={locked} />
  )
}
