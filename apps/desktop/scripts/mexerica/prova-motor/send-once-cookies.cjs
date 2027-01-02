const assert = require('node:assert/strict')
const { createRequire } = require('node:module')
const { createServer } = require('node:https')
const { X509Certificate, randomUUID } = require('node:crypto')
const { readFileSync, mkdirSync } = require('node:fs')
const { writeFile } = require('node:fs/promises')
const { once } = require('node:events')
const { join } = require('node:path')
const { app, BrowserWindow, session } = require('electron')
const [work,output] = process.argv.slice(process.argv.indexOf('--cookies')+1)
const { getPublicSuffix } = createRequire(join(work,'package.json'))('tldts')
const host='secure.fixture.test'
const cert=readFileSync(join(work,'first.crt'))
const key=readFileSync(join(work,'first.key'))
const pin=new X509Certificate(cert).fingerprint256
const include=[
  'host=one; Path=/section; Secure; HttpOnly; SameSite=Lax',
  'domain=two; Domain='+host+'; Path=/; Secure; SameSite=Strict',
  '__Host-only=three; Path=/; Secure; HttpOnly',
  '__Secure-none=four; Secure; SameSite=None; Path=/',
  'path=five; Secure',
  'persistent=six; Secure; Max-Age=1800; Path=/'
]
const update=[
  'host=gone; Path=/section; Secure; HttpOnly; SameSite=Lax; Max-Age=0',
  'expired=old; Secure; Expires=Tue, 01 Jan 2002 00:00:00 GMT; Path=/',
  'first=fresh; Secure; SameSite=Lax; Path=/',
  'second=fresh; Secure; HttpOnly; Path=/'
]
const excluded=[
  'wrong=one; Domain=other.fixture.test; Path=/; Secure',
  'parent=one; Domain=fixture.test; Path=/; Secure',
  'suffix=one; Domain=test; Path=/; Secure',
  'split=one; SameSite=None; Secure; Partitioned; Path=/',
  '__Host-domain=one; Domain='+host+'; Secure; Path=/',
  '__Host-path=one; Secure; Path=/section',
  '__Secure-insecure=one; Path=/',
  'none=one; SameSite=None; Path=/',
  'duplicate=one; Secure; Path=/; Path=/section',
  'unknown=one; Secure; Priority=High; Path=/'
]
function strictCookie(raw, source) {
  const [head,...bits]=raw.split(';').map(x=>x.trim())
  const equal=head.indexOf('='); if(equal<=0) return null
  const name=head.slice(0,equal);const value=head.slice(equal+1)
  if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)||!/^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*$/.test(value)) return null
  const attributes=new Map()
  for(const bit of bits){
    const equal=bit.indexOf('=');const key=(equal<0?bit:bit.slice(0,equal)).trim().toLowerCase()
    if(attributes.has(key)||!['domain','path','secure','httponly','samesite','expires','max-age'].includes(key))return null
    attributes.set(key,equal<0?true:bit.slice(equal+1).trim())
  }
  const hostname=new URL(source).hostname
  const domain=attributes.get('domain')
  if(domain!==undefined && (typeof domain!=='string'||domain.replace(/^\./,'').toLowerCase()!==hostname||getPublicSuffix(hostname,{allowPrivateDomains:true})===hostname)) return null
  const route=new URL(source).pathname
  const path=attributes.get('path')??(route.slice(0,route.lastIndexOf('/'))||'/')
  if(typeof path!=='string'||!path.startsWith('/')) return null
  if(['secure','httponly'].some(k=>attributes.has(k)&&attributes.get(k)!==true)) return null
  const secure=attributes.has('secure')
  if((/^__Host-/i.test(name)&&(!secure||domain!==undefined||path!=='/'))||(/^__Secure-/i.test(name)&&!secure))return null
  const sameSiteRaw=attributes.get('samesite')
  const map={lax:'lax',strict:'strict',none:'no_restriction'}
  const sameSite=sameSiteRaw===undefined?'unspecified':typeof sameSiteRaw==='string'? map[sameSiteRaw.toLowerCase()]:undefined
  if(!sameSite||(sameSite==='no_restriction'&&!secure))return null
  let expirationDate
  if(attributes.has('max-age')) {
    const delta=attributes.get('max-age');if(typeof delta!=='string'||!/^-?\d{1,7}$/.test(delta))return null
    expirationDate=Date.now()/1000+(Number(delta)>0?Number(delta):-1)
  } else if(attributes.has('expires')) {
    const expires=attributes.get('expires');if(typeof expires!=='string'||!Number.isFinite(Date.parse(expires)))return null
    expirationDate=Date.parse(expires)/1000
  }
  return {name,value,url:source,path,secure,httpOnly:attributes.has('httponly'),sameSite,...(domain===undefined?{}:{domain:hostname}),...(expirationDate===undefined?{}:{expirationDate})}
}
const pick=({name,value,domain,hostOnly,path,secure,httpOnly,sameSite,session,expirationDate})=>({name,value,domain,hostOnly,path,secure,httpOnly,sameSite,session,expirationDate})
app.commandLine.appendSwitch('host-resolver-rules',`MAP ${host} 127.0.0.1`)
mkdirSync(join(work,'cookie-profile'),{recursive:true,mode:0o700})
app.setPath('userData',join(work,'cookie-profile'))
app.disableHardwareAcceleration()
app.on('window-all-closed',()=>{})
app.whenReady().then(async()=>{
  const server=createServer({key,cert},(req,res)=>{res.writeHead(200,{'Set-Cookie':req.url.includes('?update')?update:include,'Content-Type':'text/plain'}).end('fixture')})
  server.listen(0,'127.0.0.1');await once(server,'listening')
  const source=`https://${host}:${server.address().port}/section/forms/end`
  try {
    const normal=session.fromPartition(randomUUID(),{cache:false}); const trial=session.fromPartition(randomUUID(),{cache:false})
    normal.setCertificateVerifyProc((d,cb)=>cb(d.hostname===host&&new X509Certificate(d.certificate.data).fingerprint256===pin?0:-2))
    const win=new BrowserWindow({show:false,webPreferences:{session:normal,sandbox:true,contextIsolation:true}})
    await win.loadURL(source)
    for(const test of include) {const accepted=strictCookie(test,source);assert.ok(accepted);await trial.cookies.set(accepted)}
    for(const test of excluded) assert.equal(strictCookie(test,source),null)
    assert.equal(strictCookie('fixture=blocked; Domain=co.uk; Secure','https://co.uk/fixture'),null)
    const byName=(cookies)=>new Map(cookies.map(x=>[x.name,pick(x)]));const native=byName(await normal.cookies.get({}));const replay=byName(await trial.cookies.get({}))
    assert.equal(native.size,include.length);assert.equal(replay.size,include.length)
    for(const [name,cookie] of native) {
      const expected={...cookie};const actual={...replay.get(name)}
      if(expected.expirationDate!==undefined) {assert.ok(Math.abs(expected.expirationDate-actual.expirationDate)<3);delete expected.expirationDate;delete actual.expirationDate}
      assert.deepEqual(actual,expected,name)
    }
    await win.loadURL(source+'?update')
    for(const header of update) {const accepted=strictCookie(header,source+'?update');assert.ok(accepted);await trial.cookies.set(accepted)}
    const nativeAfter=byName(await normal.cookies.get({}));const trialAfter=byName(await trial.cookies.get({}))
    for(const jar of [nativeAfter,trialAfter]) {
      assert.equal(jar.has('host'),false)
      assert.equal(jar.has('expired'),false)
      assert.equal(jar.get('first')?.value,'fresh')
      assert.equal(jar.get('second')?.httpOnly,true)
    }
    assert.deepEqual([...nativeAfter.keys()].sort(),[...trialAfter.keys()].sort())
    await writeFile(join(output,'send-once-cookies.json'),JSON.stringify({attributes:include.length,refused:excluded.length+1,deleted:true,expired:true,multiple:true})+'\n')
    console.log('Cookie fixture completed')
    win.destroy();app.exit(0)
  }finally{server.closeAllConnections();server.close()}
}).catch(e=>{console.error('Cookie fixture failed:',e.name,e.code??'');app.exit(1)})
