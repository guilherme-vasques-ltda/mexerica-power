import { useMemo } from 'react'

import { svgDataUrl } from '../../components/agent/artifacts/artifactSandbox'
import { FilePreviewFrame } from '../../components/agent/artifacts/FilePreviewFrame'

const STYLE =
  '<style>html,body{height:100%;margin:0}body{display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center}img{max-width:100%;max-height:100%;object-fit:contain}</style>'
const FILL = '<style>img{width:100%;height:100%}</style>'

/** An SVG drawn as a picture in the isolated frame, so a drawing that takes long never holds the app. */
export function SvgFrame({
  svg,
  title,
  className,
  fill = false,
  onStuck,
}: {
  svg: string
  title: string
  className?: string
  /** Drawn as large as the frame, past the size the drawing asks for. */
  fill?: boolean
  onStuck?: () => void
}) {
  const html = useMemo(
    () => `${STYLE}${fill ? FILL : ''}<img alt="" src="${svgDataUrl(svg)}">`,
    [svg, fill],
  )

  return <FilePreviewFrame html={html} title={title} className={className} onStuck={onStuck} />
}
