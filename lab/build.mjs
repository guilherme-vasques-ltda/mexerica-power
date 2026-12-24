import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'

const lab = dirname(fileURLToPath(import.meta.url))
const root = resolve(process.argv[2] || join(lab, '..'))
const desktop = join(root, 'apps/desktop')
const backend = join(root, 'apps/backend/src')
const out = resolve(process.argv[3] || join(tmpdir(), 'mesa'))
const renderer = join(out, 'dist')
const main = join(out, 'dist-electron')
const get = createRequire(join(desktop, 'package.json'))
const { build } = await import(get.resolve('vite'))
const { default: react } = await import(get.resolve('@vitejs/plugin-react'))
const { rolldown } = await import(createRequire(get.resolve('vite')).resolve('rolldown'))
const mac = process.platform === 'darwin' || process.argv[5] === 'mac-build-only'
process.chdir(desktop)
await mkdir(main, { recursive: true })
console.log('build', mac ? 'Mac' : 'smoke', 'HEAD', execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim())
const substitutes = new Map()
const fixture = (part, code) => substitutes.set(join(desktop, 'electron', part), code)
fixture('auth-session.ts', `export class AccountChangedError extends Error{};const signal = new AbortController().signal;export const authSession={context:()=>({userId:'person',api:'https://test.invalid',token:'simulation',signal}),subscribe:()=>()=>{}}`)
fixture('auth/token-store.ts', `export const secureStorageEnabled=()=>false;export const keychainFor=()=>({get:async()=>null,set:async()=>{throw Error('no secrets')},delete:async()=>{}});export const keychainStore=keychainFor()`)
fixture('main/window-session.ts', `export const activeWindowPane=()=>({sessionId:'chat',teamId:'team'})`)
fixture('main/window-session-core.ts', `export const accountKeyOf=()=>'lab'`)
fixture('main/local-runtime/index.ts', `export const localProviderCredentials=async()=>null;export const bundleRoot=()=>process.env.LAB_ROOT;export const getLocalRuntimeState=()=>({userId:'person',deviceId:'desk',connection:'online'})`)
fixture('main/mexerica/chrome-agent/controller.ts', `export const chromeBridge={},foregroundInputAllowed=()=>false`)
fixture('mexerica/notice-gate.ts', `export const openNotice=()=>{throw Error('no phone')}`)
fixture('agent/dock-terminal.ts', `export const createDockTerminalStream=()=>{throw Error('no terminal')}`)
fixture('main/env.ts', `export const isDev=false;export const PRODUCT_NAME='Mexerica'`)
fixture('main/local-runtime/cua-stream.ts', `export const localToolStreams=()=>{throw Error('no tunnel')};`+(mac ? `export {cuaDriverConfig} from '${join(desktop, 'electron/main/local-runtime/cua-stream-config.ts')}'` : `export const cuaDriverConfig=()=>({releaseInputOnInterrupt:async()=>{}})`))
fixture('window-raise.ts', `export const raiseWindow=(win)=>win.show()`)
substitutes.set(join(backend, 'config.ts'), `export const config={mexericaSkyberga:{enabled:true,live:false}}`)
substitutes.set(join(backend, 'mexerica/plugins/store.ts'), `export const mongoStore=()=>{throw Error('no store')}`)
substitutes.set(join(backend, 'mexerica/skyberga/voice-vault-routes.ts'),`export const registerVoiceVaultRoutes=()=>{}, skybergaVoiceVault=()=>{}, voiceVaultEnabled=()=>false`)
substitutes.set(join(backend, 'skyberga/live/live-session.ts'),`export const createLiveSessionHandler=()=>{throw Error('no provider')}`)
substitutes.set(join(backend, 'routes/agent/team-scope.ts'),`export const assertConversationSendable=async(c,u,t)=>c==='chat'&&u==='person'&&t==='team'`)
substitutes.set(join(backend, 'lib/claude-code-preview/preview-tools/local-exec.ts'),`export const resolveAvailableLocalExecDevices=async()=>[{ownerUserId:'person',deviceId:'desk'}]`)
substitutes.set(join(backend, 'lib/agent/devices/store.ts'),`export const isActiveTeamMember=async(u,t)=>u==='person'&&t==='team'`)
substitutes.set(join(backend, 'lib/agent/devices/local-runtime/instances.ts'),`export const requestInstances=(...args)=>globalThis.sendToTestDesktop(...args)`)
if (!mac) {
  fixture('main/mexerica/skyberga/driver.ts', `export {desktopDriver} from '${join(lab, 'smoke.ts')}'`)
  fixture('main/mexerica/skyberga/overlay-host.ts', `export {createOverlayHost} from '${join(lab, 'smoke.ts')}'`)
  fixture('main/mexerica/skyberga/input-guard.ts', `export {startSkybergaInputGuard, bindSkybergaInputGuard, dispatchWithInputGuard} from '${join(lab, 'smoke.ts')}'`)
}
const sources = {
  name: 'local-fixtures',
  resolveId(id, importer) {
    if (id.startsWith('desk:')) return join(desktop,id.slice(5))
    if (id.startsWith('server:')) return join(backend,id.slice(7))
    if (id === '@/lib/mcp/protocol') return join(backend,'lib/mcp/protocol-rpc.ts')
    const absolute = id.startsWith('@/') ? join(backend,id.slice(2)) : id.startsWith('.') && importer ? resolve(dirname(importer), id) : id
    for (const key of [absolute, absolute+'.ts', absolute+'/index.ts']) if (substitutes.has(key)) return key
    if (id.startsWith('@/')) throw new Error('import outside fixture: '+id)
    if (id === 'electron' && importer?.endsWith('/skyberga/bootstrap.ts')) return join(lab, 'microphone.mjs')
  },
  async load(id) {
    if (substitutes.has(id)) return substitutes.get(id)
    if(mac&&id.endsWith('/skyberga/step-place.ts')){
      const original=await readFile(id,'utf8')
      return original.replaceAll("return 'changed'",(_m,pos)=>`return (globalThis.stage('change',${original.slice(0,pos).split('\n').length}), 'changed')`)
        .replace('if (!sight || sight.content === place?.content) return false',`globalThis.stage('after refusal',Boolean(sight),sight?.content===place?.content,sight?.around===around,!!(place&&sight&&sameSurface(sight.window,place.window)))
      if (!sight || sight.content === place?.content) return false`)
    }
    if(mac&&id.endsWith('/skyberga/step-hands.ts'))return (await readFile(id,'utf8')).replace('const sight = sightOf(state)','const sight = sightOf(state); globalThis.view(state,sight)')
    if(mac&&id.endsWith('/skyberga/step-work.ts'))return (await readFile(id,'utf8')).replace('if (sent) attempted.add(step, target)',`globalThis.stage('outcome',index,outcome.ok?'done':outcome.reason,sent,Math.round(performance.now()-began)); if (sent) attempted.add(step, target)`)
    if (!mac && id.endsWith('/skyberga/entry.ts')) return (await readFile(id,'utf8')).replace('platform = process.platform',`platform = 'darwin'`)
    if (!mac && id.endsWith('/skyberga/bootstrap.ts')) return (await readFile(id,'utf8')).replace('createAppleSpeechAsrEngine({ executable:',`createAppleSpeechAsrEngine({ platform:'darwin', executable:`)
  },
}
async function bundle(input, file, format, plugins) {
  const b = await rolldown({
    input, platform:'node', plugins,
    external: (id, importer) => id==='electron' ? !importer?.endsWith('/skyberga/bootstrap.ts') : ['ws','@napi-rs/keyring','electron-log','electron-log/main','electron-updater','undici','node-pty','archiver','@kubernetes/client-node'].includes(id),
    treeshake: true,
    onLog(level, log, usual) {
      if (level === 'error' || /unresolved import/i.test(log.message)) return usual('error',log)
    },
  })
  const result = await b.write({ file:join(main,file), format, inlineDynamicImports:true, sourcemap:false })
  console.log(file, Object.keys(result.output[0].modules).length, 'modules')
  await b.close()
}
if (process.argv[4] !== 'renderer') {
  await bundle(join(lab,'desktop.mjs'),'main.mjs','esm',[sources])
  await bundle(join(desktop,'electron/preload.ts'),'preload.cjs','cjs',[])
}
if (process.argv[4] !== 'main') {
  const chat = await readFile(join(lab, 'chat.tsx'),'utf8')
  await build({
    configFile: false, root:desktop, envDir:false, base:'./', publicDir:false, logLevel:'warn',
    plugins:[react(),{
      name:'chat-route',
      transformIndexHtml: {order:'pre',handler:(html,ctx)=>ctx.path === '/index.html' ? `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'"><title>Conversa de teste</title></head><body><div id="root"></div><script type="module" src="/src/lab-chat.tsx"></script></body></html>`:html},
      resolveId(id) { if (id.endsWith('/src/lab-chat.tsx')) return join(desktop,'src/lab-chat.tsx') },
      load(id) {
        if (id.endsWith('/src/lab-chat.tsx')) return chat
        if (id.endsWith('/components/agent/panel/useVoiceDictation.ts')) return `export const useVoiceDictation=()=>({phase:{kind:'idle'},start:()=>{throw Error('expected local recognition')},stop(){},cancel(){}})`
      },
    }],
    build:{outDir:renderer,emptyOutDir:false,minify:false,cssMinify:false,reportCompressedSize:false,target:'esnext',
      rolldownOptions:{ input: [join(desktop, 'index.html'),join(desktop,'local-runtime/skyberga-hud.html')] }},
  })
  await cp(join(root,'brand/assets/mexeriquinhas'),join(renderer,'mexerica/mexeriquinhas'),{recursive:true})
  const index = await readFile(join(renderer,'index.html'),'utf8')
  if (!index.includes('Conversa de teste')) throw Error('missing local conversation')
}
await writeFile(join(out,'package.json'), JSON.stringify({name:'mesa',version:'1.0.0',main:'dist-electron/main.mjs'}))
console.log('assembled',basename(out),mac ? 'mac' : 'linux')
