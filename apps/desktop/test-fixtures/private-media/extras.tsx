// The areas added after review: hover card, video, PDF, SVG, session switch, fast list.
import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { flushSync } from 'react-dom'

import { queryClient } from '../../src/lib/query/client'
import { queryKeys } from '../../src/lib/query/keys'

import { clip, magenta, pdf, SVG } from './media'

const { MarkdownImage } = await import('../../src/components/agent/ReplyImage')
const { ImageLightbox } = await import('../../src/components/agent/panel/ImageLightbox')
const { ImageLinkPreview } = await import('../../src/mexerica/chat/ImageLinkPreview')
const { PreviewVideo } = await import('../../src/mexerica/chat-ui/PreviewVideo')
const { SvgButton } = await import('../../src/mexerica/svg-frame/SvgButton')
const { WorkspaceSessionPane } = await import('../../src/app/workspace/WorkspaceSessionPane')

const VIDEO = await clip()
const SMALL = magenta(120, 80)
const LINK = 'https://api.example.test/picture.png'

Object.assign(window.api, {
  fileTransferReadOne: () => Promise.resolve(new TextEncoder().encode(SVG)),
})
queryClient.setQueryData(queryKeys.agentSessions('team'), [
  { sessionId: 'chat-1', kind: 'channel' },
  { sessionId: 'task-1' },
])

const PDF = {
  fileName: 'page.pdf',
  pdf: { teamId: 'team', groupId: 'g', fileId: 'pdf', size: 1, bytes: pdf() },
}

/** One area at a time, so each recording judges its own. */
export function Extras() {
  const [area, setArea] = useState('')
  const [session, setSession] = useState('chat-1')

  Object.assign(window, {
    extras: {
      show: setArea,
      openSession: (next: string) => flushSync(() => setSession(next)),
    },
  })

  return (
    <QueryClientProvider client={queryClient}>
      {area === 'link' && (
        <ImageLinkPreview href={LINK}>
          <a href={LINK}>a linked picture</a>
        </ImageLinkPreview>
      )}
      {area === 'video' && (
        <div className="h-48 w-80">
          <PreviewVideo id="clip" src={VIDEO} />
        </div>
      )}
      {area === 'pdf' && <ImageLightbox images={[PDF]} index={0} onIndexChange={() => {}} />}
      {area === 'svg' && (
        <SvgButton
          source={{ teamId: 'team', groupId: 'g', fileId: 'svg' }}
          name="drawing.svg"
          className="h-32 w-52"
          onOpen={() => {}}
        />
      )}
      {area === 'session' && (
        <div data-testid="pane" className="flex h-48 w-full">
          <WorkspaceSessionPane
            user={{ id: 'me' } as never}
            ws={{ scope: { teamId: 'team' }, selectedSessionId: session } as never}
          />
        </div>
      )}
      {area === 'list' && (
        <div data-testid="list" className="h-64 w-64 overflow-y-auto">
          {Array.from({ length: 40 }, (_, index) => (
            <MarkdownImage key={index} src={SMALL} width={120} height={80} />
          ))}
        </div>
      )}
    </QueryClientProvider>
  )
}
