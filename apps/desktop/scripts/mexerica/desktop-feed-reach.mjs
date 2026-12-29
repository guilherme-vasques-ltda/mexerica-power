// Checks what the protected Desktop release credentials reach, with a disposable file outside the
// published paths. It publishes nothing and removes what it writes.
import { createPrivateKey } from 'node:crypto'

import { checkDesktopSigningKey } from './desktop-feed-release.mjs'
import { DESKTOP_ANNOUNCEMENT_BUCKET, DESKTOP_FILES_BUCKET } from './desktop-feed-store.mjs'
import { DOWNLOADS_BUCKET, signedRequest } from './download-s3-request.mjs'

const RECOVERY_BUCKET = 'mexerica-desktop-recovery'
const env = process.env
const key = `rehearsal/${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}-${env.GITHUB_JOB}.txt`
const bytes = Buffer.from('disposable reach check\n')

async function checkReach(name, own) {
  const account = {
    R2_ACCOUNT_ID: env.DESKTOP_FEED_R2_ACCOUNT_ID,
    R2_DOWNLOADS_ACCESS_KEY_ID: env[`DESKTOP_FEED_${name}_ACCESS_KEY_ID`],
    R2_DOWNLOADS_SECRET_ACCESS_KEY: env[`DESKTOP_FEED_${name}_SECRET_ACCESS_KEY`],
  }
  const expect = async (bucket, method, status) => {
    const { url, init } = signedRequest({
      env: account,
      bucket,
      method,
      key,
      bytes: method === 'PUT' ? bytes : undefined,
    })
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) })
    const body = Buffer.from(await response.arrayBuffer())

    if (response.status !== status)
      throw new Error(`${name}: ${method} in ${bucket} answered ${response.status}, not ${status}`)
    console.log(`${name}: ${method} in ${bucket} answered ${status}, as expected`)

    return body
  }

  // The live download space is only read.
  await expect(DOWNLOADS_BUCKET, 'GET', 403)
  for (const bucket of [DESKTOP_FILES_BUCKET, DESKTOP_ANNOUNCEMENT_BUCKET, RECOVERY_BUCKET]) {
    if (bucket === own) continue
    await expect(bucket, 'GET', 403)
    await expect(bucket, 'PUT', 403)
  }
  await expect(own, 'PUT', 200)
  try {
    if (!(await expect(own, 'GET', 200)).equals(bytes))
      throw new Error('The file read back differs')
  } finally {
    await expect(own, 'DELETE', 204)
  }
  await expect(own, 'GET', 404)
}

await checkReach('FILES', DESKTOP_FILES_BUCKET)
if (process.argv[2] === 'release') {
  await checkReach('ANNOUNCEMENT', DESKTOP_ANNOUNCEMENT_BUCKET)
  const der = Buffer.from(env.DESKTOP_RELEASE_ED25519_PKCS8_B64 ?? '', 'base64')

  checkDesktopSigningKey(
    createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }),
    env.EXPECTED_PUBLIC_KEY,
  )
  console.log(`The protected key matches ${env.EXPECTED_PUBLIC_KEY}`)
}
