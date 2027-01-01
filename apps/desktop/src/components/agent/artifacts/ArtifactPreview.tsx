// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'

import { PrivateMedia } from '../../../mexerica/broadcast-mode/PrivateMedia'
import { SvgFrame } from '../../../mexerica/svg-frame/SvgFrame'
import { useUndrawable } from '../../../mexerica/svg-frame/useUndrawable'
import { MessageResponse } from '../MessageResponse'

import { ArtifactThumbnail } from './ArtifactFrame'
import { ARTIFACT_DOCUMENT_TYPE } from './artifactTypography'

import type { ArtifactPayload } from './artifactPayload'

/** Fades a clipped excerpt out at the bottom edge of the preview. */
const FADE = '[mask-image:linear-gradient(to_bottom,black_55%,transparent)]'

/** The first screen of the artifact, the way it will look when opened. */
export function ArtifactPreview({
  payload,
  teamId,
}: {
  payload: ArtifactPayload
  teamId: string | undefined
}) {
  const { undrawable, onStuck } = useUndrawable(payload.kind, payload.content)

  const preview = (
    <span className="relative block aspect-[16/7] w-full overflow-hidden border-b border-line-control">
      {payload.kind === 'html' && (
        <ArtifactThumbnail html={payload.content} title={payload.title} />
      )}
      {payload.kind === 'svg' && !undrawable && (
        <span aria-hidden inert className="pointer-events-none absolute inset-0 block bg-white p-5">
          <SvgFrame
            svg={payload.content}
            title={payload.title}
            className="h-full w-full"
            onStuck={onStuck}
          />
        </span>
      )}
      {payload.kind === 'markdown' && (
        <span
          aria-hidden
          inert
          className={clsx(
            'absolute inset-0 block overflow-hidden bg-surface-muted px-6 pt-5',
            FADE,
          )}
        >
          <MessageResponse
            className={clsx(
              ARTIFACT_DOCUMENT_TYPE,
              'pointer-events-none origin-top-left scale-[0.7] [width:142.857%]',
            )}
            teamId={teamId}
          >
            {payload.content.slice(0, 2400)}
          </MessageResponse>
        </span>
      )}
      {(payload.kind === 'code' || (payload.kind === 'svg' && undrawable)) && (
        <span
          aria-hidden
          className={clsx('absolute inset-0 block overflow-hidden bg-surface-muted', FADE)}
        >
          <pre className="m-0 px-4 py-3.5 font-mono text-[11.5px] leading-[18px] text-secondary">
            {payload.content.split('\n').slice(0, 14).join('\n')}
          </pre>
        </span>
      )}
    </span>
  )

  // An excerpt keeps its text readable; its images are shown from the artifact once opened.
  return (
    <PrivateMedia
      kind="preview"
      itemKey={payload.content}
      className="block w-full"
      toggle={payload.kind === 'html' || payload.kind === 'svg'}
      inert={false}
    >
      {preview}
    </PrivateMedia>
  )
}
