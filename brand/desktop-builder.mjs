// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import identity from '../apps/backend/src/mexerica/identity.json' with { type: 'json' }

export default {
  protocols: [{ name: identity.profileName, schemes: [identity.publicScheme] }],
  extraMetadata: {
    name: identity.diskSlug,
    productName: identity.profileName,
  },
}
