import identity from '../apps/backend/src/mexerica/identity.json' with { type: 'json' }

const prefix = identity.credentialServicePrefix

export const credentialServices = {
  session: `${prefix}.desktop.session`,
  provider: `${prefix}.desktop.provider`,
  vault: `${prefix}.desktop.vault`,
}
