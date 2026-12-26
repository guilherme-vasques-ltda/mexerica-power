import { useSyncExternalStore } from 'react'

import {
  pickArtifactVersion,
  showingArtifactPdf,
  subscribeSessionArtifacts,
} from '../../lib/sessionArtifacts'

import { canPrintReports } from './availability'

import type { ArtifactVersion } from '../../components/agent/artifacts/artifactPayload'

export type ReportMode = { pdf: boolean; show: (pdf: boolean) => void }

export function useReportMode(
  sessionId: string | null | undefined,
  current: ArtifactVersion | undefined,
  picked: number | undefined,
  setView: (mode: 'preview') => void,
): ReportMode | null {
  const pdf = useSyncExternalStore(subscribeSessionArtifacts, () =>
    Boolean(sessionId && current && showingArtifactPdf(sessionId, current.artifactId)),
  )

  if (!sessionId || current?.kind !== 'html' || !canPrintReports()) return null

  return {
    pdf,
    show: (next) => {
      setView('preview')
      pickArtifactVersion(sessionId, current.artifactId, picked ?? null, next)
    },
  }
}
