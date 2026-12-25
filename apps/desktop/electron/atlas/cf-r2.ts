import { cfBase } from './cf-dns'
import { call } from './client'

import type {
  CloudflareR2Bucket,
  CloudflareR2BucketInput,
  CloudflareR2CredentialsStatus,
} from '../../shared/types/cloudflare.ts'

export type { CloudflareR2BucketInput } from '../../shared/types/cloudflare.ts'

export async function getCloudflareR2Credentials(
  teamId: string,
  accountId: string,
): Promise<CloudflareR2CredentialsStatus> {
  return call<CloudflareR2CredentialsStatus>(
    'GET',
    `${cfBase(teamId, accountId)}/r2/s3-credentials`,
  )
}

export async function bindCloudflareR2Credentials(
  teamId: string,
  accountId: string,
  input: { accessKeyId: string; secretAccessKey: string },
): Promise<CloudflareR2CredentialsStatus> {
  return call<CloudflareR2CredentialsStatus>(
    'PUT',
    `${cfBase(teamId, accountId)}/r2/s3-credentials`,
    input,
  )
}

export async function listCloudflareR2Buckets(
  teamId: string,
  accountId: string,
): Promise<CloudflareR2Bucket[]> {
  const data = await call<{ buckets: CloudflareR2Bucket[] }>(
    'GET',
    `${cfBase(teamId, accountId)}/r2/buckets`,
  )

  return data.buckets ?? []
}

export async function createCloudflareR2Bucket(
  teamId: string,
  accountId: string,
  input: CloudflareR2BucketInput,
): Promise<CloudflareR2Bucket> {
  return call<CloudflareR2Bucket>('POST', `${cfBase(teamId, accountId)}/r2/buckets`, input, {
    retry: false,
  })
}

export async function deleteCloudflareR2Bucket(
  teamId: string,
  accountId: string,
  bucketName: string,
): Promise<void> {
  await call<void>(
    'DELETE',
    `${cfBase(teamId, accountId)}/r2/buckets/${encodeURIComponent(bucketName)}`,
  )
}
