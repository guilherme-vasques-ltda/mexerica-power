import { createHash, createHmac } from 'node:crypto'

export const DOWNLOADS_BUCKET = 'mexerica-power-downloads'

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const hmac = (key, text) => createHmac('sha256', key).update(text).digest()

export function signedRequest({
  method,
  key,
  bytes = Buffer.alloc(0),
  headers = {},
  env = process.env,
  now = new Date(),
  bucket = DOWNLOADS_BUCKET,
}) {
  const account = env.R2_ACCOUNT_ID
  const id = env.R2_DOWNLOADS_ACCESS_KEY_ID
  const secret = env.R2_DOWNLOADS_SECRET_ACCESS_KEY

  if (!account || !id || !secret)
    throw new Error(
      'set R2_ACCOUNT_ID, R2_DOWNLOADS_ACCESS_KEY_ID and R2_DOWNLOADS_SECRET_ACCESS_KEY',
    )
  if (!/^[a-f0-9]{32}$/u.test(account))
    throw new Error('R2_ACCOUNT_ID must be the 32-character account id')
  const host = `${account}.r2.cloudflarestorage.com`
  const path = `/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`
  const stamp = now
    .toISOString()
    .replace(/[-:]/gu, '')
    .replace(/\.\d{3}/u, '')
  const day = stamp.slice(0, 8)
  const all = {
    ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])),
    host,
    'x-amz-content-sha256': digest(bytes),
    'x-amz-date': stamp,
  }
  const names = Object.keys(all).sort()
  const canonical = [
    method,
    path,
    '',
    ...names.map((n) => `${n}:${all[n].trim()}`),
    '',
    names.join(';'),
    all['x-amz-content-sha256'],
  ].join('\n')
  const scope = `${day}/auto/s3/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, digest(canonical)].join('\n')
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${secret}`, day), 'auto'), 's3'), 'aws4_request')
  const signature = createHmac('sha256', signingKey).update(toSign).digest('hex')

  delete all.host

  return {
    url: `https://${host}${path}`,
    init: {
      method,
      headers: {
        ...all,
        authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
      },
      body: method === 'PUT' ? bytes : undefined,
    },
  }
}
