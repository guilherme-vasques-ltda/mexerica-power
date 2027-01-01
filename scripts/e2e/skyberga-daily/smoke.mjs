import { startStack } from '../stack.ts'
import { stopAll } from '../processes.ts'
import { resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
const t = Date.now()
try { const s = await startStack({ backendStub: { preload: resolve(import.meta.dirname, '../cli-release-stub.ts'), env: { LINEAR_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64') } } }); console.log('stack up', Date.now() - t, s.apiUrl) } catch (e) { console.log('failed', e.message) }
await stopAll(); process.exit()
