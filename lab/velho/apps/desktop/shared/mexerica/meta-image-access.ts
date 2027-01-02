export type MetaImageConnectionView = {
  status: 'unavailable' | 'missing' | 'ready' | 'invalid' | 'outdated'
  revision?: string
  payerLabel?: string
}

export type MetaImageConnect = {
  revision: string
  apiKey: string
  payerLabel: string
  confirmedOwnAccount: true
}

export type MetaImageRevoke = { revision: string }

export type MetaImageConnectionApi = {
  imageStudioMetaRead?(teamId: string): Promise<MetaImageConnectionView>
  imageStudioMetaConnect?(teamId: string, input: MetaImageConnect): Promise<MetaImageConnectionView>
  imageStudioMetaRevoke?(teamId: string, input: MetaImageRevoke): Promise<MetaImageConnectionView>
}
