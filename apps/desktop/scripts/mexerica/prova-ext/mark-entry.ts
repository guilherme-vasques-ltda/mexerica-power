import { ControlBanner } from '../../../chrome-extension/control-banner.ts'

const banner = new ControlBanner()
banner.mount(() => banner.release())
Object.assign(globalThis, {
  leaveMark: (marker: string) => banner.prove(marker),
  checkMark: (marker: string) => banner.proved(marker),
})
