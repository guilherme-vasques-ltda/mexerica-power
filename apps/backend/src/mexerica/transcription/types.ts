/** Managed minutes a person used in one calendar month (UTC), with what running files hold. */
export type TranscriptionUsage = {
  /** `<userId>:<YYYY-MM>`, so a new month starts empty without a reset job. */
  _id: string
  userId: string
  month: string
  minutes: number
  reserved: number
  updatedAt: Date
}

/** A person's monthly limit, written only by an admin route or the commercial server. */
export type TranscriptionQuota = {
  _id: string
  limitMinutes: number
  source: 'admin' | 'commercial' | 'operator'
  updatedAt: Date
}

/** Where a transcription is paid from: the person's own provider key, or the operator's. */
export type TranscriptionPayment = 'personal' | 'managed'
