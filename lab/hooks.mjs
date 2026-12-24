import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
const main = new URL('../apps/desktop/electron/', import.meta.url).href
const stubs = {
  'auth/token-store.ts': `export const keychainFor=()=>({get:async()=>null,set:async()=>{},delete:async()=>{}})`,
  'mexerica/vault-totp/capture-guard.ts': `export const captureHeld=()=>false`,
  'auth-session.ts': `const signal=new AbortController().signal;export const authSession={context:()=>({token:'t',userId:'u',api:'http://127.0.0.1:9',signal}),subscribe:()=>()=>{}}`,
  'window-raise.ts': `export const raiseWindow=()=>{}`,
  'main/env.ts': `export const isDev=false;export const PRODUCT_NAME='Mexerica'`,
  'main/local-runtime/index.ts': `export const bundleRoot=()=>process.env.LAB_ROOT;export const getLocalRuntimeState=()=>({userId:'u',deviceId:'d',connection:'online'})`,
  'main/local-runtime/mac-screen-app.ts': `export const computerGate=()=>()=>true`,
  'main/window-session-core.ts': `export const accountKeyOf=()=>'acc'`,
  'main/window-session.ts': `export const activeWindowPane=()=>({sessionId:'chat',teamId:'team'})`,
  'main/mexerica/skyberga/availability.ts': `export const cloudAvailability=async()=>null`,
}
const electron = `import {execFile} from 'node:child_process'
const D={id:Number(process.env.LAB_DISPLAY||1),scaleFactor:Number(process.env.LAB_SCALE||1)}
export const app={getPath:()=>process.env.LAB_DATA,isPackaged:true,getVersion:()=>'0',on(){},whenReady:async()=>{}}
export const screen={getDisplayMatching:()=>D,getPrimaryDisplay:()=>D,getCursorScreenPoint:()=>({x:0,y:0})}
export const clipboard={writeText(){}}
export const shell={openExternal:(u)=>new Promise((r,j)=>execFile('/usr/bin/open',[u],(e)=>e?j(e):r()))}
export const systemPreferences={getMediaAccessStatus:()=>'denied'}
export class BrowserWindow{static getAllWindows(){return[]}}
export const ipcMain={handle(){},removeHandler(){},on(){}};export const session={};export const nativeImage={};export const net={};export const dialog={};export const safeStorage={isEncryptionAvailable:()=>false}
export default {app,screen,clipboard,shell,systemPreferences,BrowserWindow,ipcMain}`
const js = (s) => 'data:text/javascript,' + encodeURIComponent(s)
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === '@/lib/mcp/protocol') return {url: new URL('../apps/backend/src/lib/mcp/protocol-rpc.ts', import.meta.url).href, shortCircuit: true}
    if (spec === 'electron') return { url: js(electron.replace("import {execFile} from 'node:child_process'", "const {execFile}=process.getBuiltinModule('node:child_process')")), shortCircuit: true }
    let r
    try { r = next(spec, ctx) } catch (e) {
      if (spec.startsWith('.') && ctx.parentURL) for (const x of ['.ts', '/index.ts']) { const u = new URL(spec + x, ctx.parentURL); if (existsSync(u)) return { url: u.href, shortCircuit: true, format: 'module-typescript' } }
      throw e
    }
    if (r.url.startsWith(main)) { const k = r.url.slice(main.length); if (stubs[k]) return { url: js(stubs[k]), shortCircuit: true } }
    return r
  },
})
