import { isAbsolute } from 'node:path'

/** Where files that must last go: a folder on a persistent volume, or a bucket. */
export type FilesPlace =
  | { dir: string }
  | {
      bucket: string
      endpoint: string
      region: string
      accessKeyId: string
      secretAccessKey: string
    }

type Settings = Record<
  'dir' | 'bucket' | 'endpoint' | 'region' | 'accessKeyId' | 'secretAccessKey',
  string | undefined
>

/** The bucket when one is named, all five settings or nothing; else the folder; else none. */
export function filesPlace({ dir, bucket, ...s3 }: Settings): FilesPlace | null {
  if (!bucket) return dir && isAbsolute(dir) ? { dir } : null
  const { endpoint, region, accessKeyId, secretAccessKey } = s3

  return endpoint && region && accessKeyId && secretAccessKey
    ? { bucket, endpoint: new URL(endpoint).origin, region, accessKeyId, secretAccessKey }
    : null
}
