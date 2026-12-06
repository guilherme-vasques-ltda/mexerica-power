// The result a record ends with, sealed to it and saved with the `writing` step.
import { TRANSCRIPT_STATES } from '@/mexerica/whatsapp/inbox-transcript'
import { openSessionValue, sealSessionValue } from '@/mexerica/whatsapp/session-crypto'

import { jobContext } from './jobs'

import type { TranscriptionJob } from './jobs'
import type { TranscriptState } from '@/mexerica/whatsapp/inbox-transcript'
import type { SealedValue, SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

/** What the message gets once the record ends. */
export type JobResult = {
  state: TranscriptState
  language?: string | null
  text?: string
  /** What the provider billed, kept with the result so the minutes are settled from it. */
  billedSeconds?: number
}

const resultContext = (id: string) => `${jobContext(id)}:result`

/** The result, sealed to this record, to save with the `writing` step. */
export function sealJobResult(keys: SessionSealKeys, id: string, result: JobResult): SealedValue {
  return sealSessionValue(keys, resultContext(id), JSON.stringify(result))
}

/** The saved result of a record, or null when it has none or it does not open with these keys. */
export function openJobResult(keys: SessionSealKeys, job: TranscriptionJob): JobResult | null {
  if (!job.result) return null
  try {
    const value = JSON.parse(
      openSessionValue(keys, resultContext(job._id), job.result).plaintext,
    ) as Partial<JobResult> | undefined
    const states: readonly string[] = TRANSCRIPT_STATES

    if (typeof value?.state !== 'string' || !states.includes(value.state)) return null

    return {
      state: value.state,
      ...(typeof value.language === 'string' ? { language: value.language } : {}),
      ...(typeof value.text === 'string' ? { text: value.text } : {}),
      ...(typeof value.billedSeconds === 'number' ? { billedSeconds: value.billedSeconds } : {}),
    }
  } catch {
    return null
  }
}
