import identity from '../apps/backend/src/mexerica/identity.json' with { type: 'json' }

export default {
  extraMetadata: {
    name: identity.diskSlug,
    productName: identity.profileName,
  },
}
