// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The file-transfer and skills stores, on this computer only.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { artifacts, installed, spawn, until } from './processes.ts'

// Keep the tag in step with deploy/compose/docker-compose.yml and the e2e workflow's pull.
export const STORAGE_IMAGE = 'rustfs/rustfs:1.0.0'
const BUCKET = 'nuphos-e2e-transfers'
const SKILLS_BUCKET = 'nuphos-e2e-skills'
const ACCESS_KEY = 'local-e2e-storage-access-key'
const SECRET_KEY = 'local-e2e-storage-secret-key-not-a-production-credential'

/** Creates a bucket; RustFS answers its health check before its S3 API, so this is retried. */
function createBucket(endpoint: string, bucket: string): boolean {
  const status = spawnSync(
    'curl',
    [
      '-s',
      '-o',
      '/dev/null',
      '-w',
      '%{http_code}',
      '-X',
      'PUT',
      '-H',
      'x-amz-content-sha256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      '--aws-sigv4',
      'aws:amz:us-east-1:s3',
      '--user',
      `${ACCESS_KEY}:${SECRET_KEY}`,
      `${endpoint}/${bucket}`,
    ],
    { encoding: 'utf8' },
  ).stdout

  return status === '200' || status === '409'
}

/** A rustfs on this computer (RUSTFS names it), else the image the compose stack runs. */
function spawnStorage(address: string) {
  const rustfs = process.env.RUSTFS ?? 'rustfs'

  if (installed(rustfs)) {
    const data = join(artifacts, 'storage')

    mkdirSync(data, { recursive: true })
    spawn('storage', [rustfs, 'server', data], {
      env: {
        RUSTFS_ACCESS_KEY: ACCESS_KEY,
        RUSTFS_SECRET_KEY: SECRET_KEY,
        RUSTFS_ADDRESS: address,
        // Its console would listen on every interface.
        RUSTFS_CONSOLE_ENABLE: 'false',
      },
    })
  } else {
    spawn('storage', [
      'docker',
      'run',
      '--rm',
      '-e',
      `RUSTFS_ACCESS_KEY=${ACCESS_KEY}`,
      '-e',
      `RUSTFS_SECRET_KEY=${SECRET_KEY}`,
      '-e',
      'RUSTFS_ADDRESS=0.0.0.0:9000',
      '-p',
      `${address}:9000`,
      STORAGE_IMAGE,
    ])
  }
}

/** Starts the store and returns the backend's settings for it. */
export async function startStorage(port: number): Promise<Record<string, string>> {
  const address = `127.0.0.1:${String(port)}`
  const endpoint = `http://${address}`

  spawnStorage(address)
  for (const bucket of [BUCKET, SKILLS_BUCKET])
    await until(`the ${bucket} bucket to exist`, async () => createBucket(endpoint, bucket))

  return {
    NUPHOS_FILE_TRANSFER_S3_BUCKET: BUCKET,
    NUPHOS_FILE_TRANSFER_S3_ACCESS_KEY_ID: ACCESS_KEY,
    NUPHOS_FILE_TRANSFER_S3_SECRET_ACCESS_KEY: SECRET_KEY,
    NUPHOS_FILE_TRANSFER_S3_ENDPOINT: endpoint,
    // Every client in a run (the app, the computers) reaches the store at this same loopback
    // address, which s3-provider.ts counts as internal unless it is also named public.
    NUPHOS_FILE_TRANSFER_S3_PUBLIC_ENDPOINT: endpoint,
    ATLAS_SKILLS_BUCKET: SKILLS_BUCKET,
    ATLAS_SKILLS_S3_ACCESS_KEY_ID: ACCESS_KEY,
    ATLAS_SKILLS_S3_SECRET_ACCESS_KEY: SECRET_KEY,
    ATLAS_SKILLS_S3_ENDPOINT: endpoint,
  }
}
