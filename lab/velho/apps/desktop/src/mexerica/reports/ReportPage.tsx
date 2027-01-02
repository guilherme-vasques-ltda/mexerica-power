import { useMutation } from '@tanstack/react-query'
import { ArrowLeft, Download } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'

import { ArtifactFrame } from '../../components/agent/artifacts/ArtifactFrame'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { uploadDriveFile } from '../drive/client'
import { useDriveEnabled } from '../drive/useDriveEnabled'

import { snapshotOf } from './snapshot'

import type { ArtifactVersion } from '../../components/agent/artifacts/artifactPayload'
import type { ReportMode } from './useReportMode'

const ReportPdfPreview = lazy(() => import('./ReportPdfPreview'))

type Props = {
  teamId: string
  version: ArtifactVersion
  report: ReportMode | null
  onError: (message: string) => void
}

/** The page stays mounted at the same size, so going back preserves its filters. */
export function ReportPage({ version, teamId, report, onError }: Props) {
  const [ready, setReady] = useState<{ page: HTMLIFrameElement; html: string }>()
  const page = ready?.html === version.content ? ready.page : undefined

  return (
    <div className="relative flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1" inert={report?.pdf}>
        <ArtifactFrame
          html={version.content}
          title={version.title}
          className="h-full w-full"
          onReady={report ? (frame) => setReady({ page: frame, html: version.content }) : undefined}
          onError={onError}
        />
      </div>
      {report?.pdf && (
        <PrintPreview
          key={version.version}
          teamId={teamId}
          page={page}
          version={version}
          onBack={() => report.show(false)}
        />
      )}
    </div>
  )
}

type Printed = { bytes: Uint8Array<ArrayBuffer>; file: File }

function PrintPreview({
  teamId,
  page,
  version,
  onBack,
}: Pick<Props, 'teamId' | 'version'> & { page?: HTMLIFrameElement; onBack: () => void }) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<Printed | 'failed'>()
  const user = useCurrentUser()
  const drive = useDriveEnabled()
  const name = version.title
    .replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '-')
    .replace(/\.(?:html?|pdf)$/iu, '')
    .trim()
    .slice(0, 110)
  const filename = `${name || version.artifactId} v${String(version.version)}.pdf`

  useEffect(() => {
    let current = true
    const timer = setTimeout(() => {
      current = false
      setResult('failed')
    }, 45_000)

    async function print(frame: Window) {
      try {
        const html = await snapshotOf(frame)

        if (!current) return
        const bytes = await window.api.mexericaReportPdf(html)

        if (current)
          setResult({ bytes, file: new File([bytes], filename, { type: 'application/pdf' }) })
      } catch {
        if (current) setResult('failed')
      } finally {
        clearTimeout(timer)
      }
    }
    if (page?.contentWindow) void print(page.contentWindow)

    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [page, attempt, filename])

  const printed =
    page && result && result !== 'failed' && result.file.name === filename ? result : null

  return (
    <div className="absolute inset-0 flex min-h-0 flex-col bg-main">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <Button size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeft aria-hidden className="size-3.5 rtl:rotate-180" />
          {t('Page')}
        </Button>
        <span className="min-w-0 flex-1 truncate text-xs text-secondary" title={filename}>
          {filename}
        </span>
        {printed && (
          <>
            <Button size="sm" variant="secondary" onClick={() => download(printed.file)}>
              <Download aria-hidden className="size-3.5" />
              {t('Download')}
            </Button>
            {user && drive && (
              <SavePdf key={user.id} teamId={teamId} userId={user.id} file={printed.file} />
            )}
          </>
        )}
      </div>
      {printed ? (
        <div className="min-h-0 flex-1">
          <PrivateMedia
            itemKey={`report-pdf:${version.artifactId}:${String(version.version)}`}
            kind="document"
            className="block h-full w-full"
          >
            <Suspense fallback={<p role="status">{t('Preparing…')}</p>}>
              <ReportPdfPreview bytes={printed.bytes} />
            </Suspense>
          </PrivateMedia>
        </div>
      ) : (
        <div
          role="status"
          className="flex flex-1 flex-wrap items-center justify-center gap-2 text-sm text-secondary"
        >
          {result === 'failed' ? (
            <>
              {t('Preview unavailable')}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setResult(undefined)
                  setAttempt((n) => n + 1)
                }}
              >
                {t('Try again')}
              </Button>
            </>
          ) : (
            t('Preparing…')
          )}
        </div>
      )}
    </div>
  )
}

function download(file: File) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(file)

  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

function SavePdf({ teamId, userId, file }: { teamId: string; userId: string; file: File }) {
  const save = useMutation(
    {
      mutationFn: () => uploadDriveFile(teamId, userId, { scope: 'personal' }, '', file),
      retry: false,
      onSuccess: () => {
        toast.success(t('Saved in Drive'), file.name)
        void queryClient.invalidateQueries({
          queryKey: [
            ...queryKeys.team(teamId),
            'drive',
            userId,
            'files',
            { scope: 'personal' },
            '',
          ],
        })
      },
      onError: (error) =>
        toast.apiError(t('Could not save to Drive'), error, { fallback: t('Try again.') }),
    },
    queryClient,
  )

  return (
    <Button
      size="sm"
      variant={save.isSuccess ? 'ghost' : 'primary'}
      disabled={save.isPending || save.isSuccess}
      title={t('Personal')}
      onClick={() => save.mutate()}
    >
      {save.isSuccess ? t('Saved in Drive') : save.isPending ? t('Saving…') : t('Save to Drive')}
    </Button>
  )
}
