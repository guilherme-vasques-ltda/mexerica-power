import { chmodSync } from 'node:fs'

import { broker } from './broker.mjs'
import { cleanStale, verifyImage } from './runner.mjs'

const image = process.argv[2]
const path = '/run/mexerica-sandbox/run.sock'

await cleanStale()
if (image !== 'clean') {
  await verifyImage(image)
  broker(image).listen(path, () => chmodSync(path, 0o660))
}
