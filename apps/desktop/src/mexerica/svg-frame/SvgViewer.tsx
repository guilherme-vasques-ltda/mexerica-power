import { useEffect, useMemo } from 'react'

import { ZoomableImage } from '../../components/agent/panel/ZoomableImage'

import { SvgFrame } from './SvgFrame'
import { SvgMissing } from './SvgMissing'
import { svgSize } from './svgSize'
import { useSvgFile } from './useSvgFile'

import type { ZoomableImageProps } from '../../components/agent/panel/ZoomableImage'
import type { SvgSource } from './useSvgFile'

/** An SVG file full size: the viewer zooms by resizing the isolated frame it is drawn in. */
export function SvgViewer({
  source,
  ...viewer
}: { source: SvgSource } & Omit<ZoomableImageProps, 'url' | 'drawing'>) {
  const { svg, isPending, onStuck } = useSvgFile(source)
  const size = useMemo(() => (svg ? svgSize(svg) : undefined), [svg])
  const { setSize } = viewer.zoom

  useEffect(() => {
    if (size) setSize(size)
  }, [size, setSize])

  if (!svg) return <SvgMissing name={viewer.fileName} isPending={isPending} />

  return (
    <ZoomableImage
      {...viewer}
      url={source.fileId}
      drawing={
        <SvgFrame
          svg={svg}
          title={viewer.fileName}
          className="h-full w-full"
          fill
          onStuck={onStuck}
        />
      }
    />
  )
}
