import { config } from '@/config'

export const acpInitializeParams = () => ({
  protocolVersion: 1,
  clientCapabilities: {
    _meta: {
      'dev.openab/sessionSnapshots': true,
      // MEP-904: runtimes that predate it ignore the field.
      'dev.openab/idleHibernation': config.mexericaIdleHibernation,
    },
  },
  clientInfo: { name: 'nuphos', version: 'poc' },
})
