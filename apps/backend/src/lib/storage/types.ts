// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Storage-provider boundary for the temporary file-transfer store. The default
// implementation is the Zeabur-owned S3 bucket; a future team-level BYOS S3
// plugs in behind the same interface without any route/agent changes. Providers
// only ever mint short-lived presigned URLs and delete objects — the backend is
// never in the file data path.

export type PresignedUrl = {
  url: string
  // Absolute expiry of the signed URL.
  expiresAt: Date
}

export type StorageObjectRef = {
  bucket: string
  region: string
  key: string
}

export type StorageObjectHead = {
  size: number
  contentType: string | null
}

export type StoredPart = { number: number; size: number; etag: string }

export type OpenUpload = { key: string; uploadId: string; startedAt: Date }

export type StorageProvider = {
  // Stable key persisted on transfer records (e.g. 's3').
  readonly id: string
  // The bucket/region new objects are written to. Persisted per-item so
  // downloads survive a later provider switch.
  readonly bucket: string
  readonly region: string

  // Presigned PUT for a direct client→store upload.
  presignUpload(
    key: string,
    contentType: string | null,
    expiresInSeconds: number,
    size: number,
  ): Promise<PresignedUrl>

  // Presigned GET for a direct store→client download.
  presignDownload(
    ref: StorageObjectRef,
    downloadFileName: string,
    expiresInSeconds: number,
    // The type the file is served with, whatever type it was stored with.
    contentType?: string,
  ): Promise<PresignedUrl>

  // Confirm an object exists and read its real size/type (used at finalize).
  // Returns null when the object is absent.
  headObject(ref: StorageObjectRef): Promise<StorageObjectHead | null>

  // Best-effort delete (used when a transfer is cancelled/cleaned up; the
  // bucket lifecycle rule is the backstop).
  deleteObject(ref: StorageObjectRef): Promise<void>

  // Mexerica (MEP-796): restarts the object's age for the bucket lifecycle rule, so a file a
  // held send still needs outlives the rule's backstop. Providers without it keep the rule's age.
  refreshObject?(ref: StorageObjectRef): Promise<void>

  // Mexerica (MEP-725): an upload in parts, all five or none. listParts and joinParts treat an
  // upload the store no longer knows as gone (null, or nothing to join), not as an error.
  startParts?(key: string, contentType: string | null): Promise<string>
  presignPart?(
    ref: StorageObjectRef,
    uploadId: string,
    number: number,
    expiresInSeconds: number,
    size: number,
  ): Promise<PresignedUrl>
  listParts?(ref: StorageObjectRef, uploadId: string): Promise<StoredPart[] | null>
  joinParts?(ref: StorageObjectRef, uploadId: string, parts: StoredPart[]): Promise<void>
  abortParts?(ref: StorageObjectRef, uploadId: string): Promise<void>
  // Uploads under `prefix` that were started and neither joined nor aborted (MEP-1840).
  openUploads?(prefix: string): Promise<OpenUpload[]>
}
