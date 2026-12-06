/** Managed minutes a person used in one calendar month (UTC), with what running files hold. */
export type TranscriptionUsage = {
  /** `<userId>:<YYYY-MM>`, so a new month starts empty without a reset job. */
  _id: string
  userId: string
  month: string
  minutes: number
  reserved: number
  /** What each running file holds, by queue record, so a hold is taken and given back once. */
  holds?: Record<string, { minutes: number; at: Date }>
  /** Minutes the provider billed past what a file held: the operator's, never the person's. */
  absorbed?: number
  /** Settled files whose minutes past the free ones are not in the ledger yet, by queue record. */
  billed?: Record<string, { entry: string; past: number; at: Date }>
  updatedAt: Date
}

/** Managed minutes one file used past the free ones: what the commercial server may charge. */
export type TranscriptionLedgerEntry = {
  /** The queue record and when it was made, so one file is written once. */
  _id: string
  userId: string
  month: string
  minutes: number
  at: Date
  /** When the commercial server confirmed it read the entry; unread ones are served again. */
  readAt?: Date
}

/** When the operator was last warned about the month's managed minutes. */
export type TranscriptionAlert = { _id: string; at: Date }

/** A person's monthly limit, written only by an admin route or the commercial server. */
export type TranscriptionQuota = {
  _id: string
  limitMinutes: number
  source: 'admin' | 'commercial' | 'operator'
  updatedAt: Date
}

/** Where a transcription is paid from: the person's own provider key, or the operator's. */
export type TranscriptionPayment = 'personal' | 'managed'
