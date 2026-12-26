import { useMemo, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'

import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import 'react-pdf/dist/Page/TextLayer.css'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { usePaneWidth } from './usePaneWidth'

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc

const options = { isEvalSupported: false, enableXfa: false, useWasm: false }

export default function ReportPdfPreview({ bytes }: { bytes: Uint8Array<ArrayBuffer> }) {
  const [pane, width] = usePaneWidth()
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const file = useMemo(() => ({ data: bytes.slice() }), [bytes])
  const loading = <p role="status">{t('Preparing…')}</p>
  const unavailable = <p role="status">{t('Preview unavailable')}</p>

  return (
    <div className="flex h-full min-w-0 flex-col">
      {total > 1 && (
        <div className="flex shrink-0 items-center justify-center gap-2 px-3 py-1.5 text-xs text-secondary">
          <Button size="xs" variant="ghost" onClick={() => setPage(page - 1)} disabled={page === 1}>
            {t('Previous page')}
          </Button>
          <span role="status" className="tabular-nums">
            {page} / {total}
          </span>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setPage(page + 1)}
            disabled={page === total}
          >
            {t('Next page')}
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto bg-surface-muted p-2 text-sm text-secondary">
        <div ref={pane}>
          {width > 0 && (
            <Document
              file={file}
              options={options}
              loading={loading}
              error={unavailable}
              onLoadSuccess={({ numPages }) => setTotal(numPages)}
            >
              <Page
                pageNumber={page}
                width={width}
                devicePixelRatio={Math.min(window.devicePixelRatio, 2)}
                renderAnnotationLayer={false}
                loading={loading}
                error={unavailable}
              />
            </Document>
          )}
        </div>
      </div>
    </div>
  )
}
