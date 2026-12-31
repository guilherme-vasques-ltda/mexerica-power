export const homedir = () => '/web'
export const tmpdir = () => '/web/tmp'
export const hostname = () => 'web'
export const platform = () => 'linux'
export const release = () => ''
export const arch = () => 'x64'
export const type = () => 'Linux'
export const EOL = '\n'
export const devNull = '/dev/null'

const none = () => []

export const cpus = none
export const totalmem = () => 0
export const freemem = () => 0
export const uptime = () => 0
export const userInfo = () => ({ username: 'web', homedir: '/web', shell: '', uid: 0, gid: 0 })
export const networkInterfaces = () => ({})
export const constants = { signals: {} }
export const loadavg = none
export const availableParallelism = () => 1
export default {
  homedir,
  tmpdir,
  hostname,
  platform,
  release,
  arch,
  type,
  EOL,
  cpus,
  totalmem,
  freemem,
  uptime,
  userInfo,
  networkInterfaces,
  constants,
  loadavg,
  availableParallelism,
}
