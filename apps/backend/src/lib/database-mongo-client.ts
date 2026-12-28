import { MongoClient } from 'mongodb'

import type { MongoNetworkOptions } from '@/lib/database-network'

export type { MongoNetworkOptions } from '@/lib/database-network'

export function databaseMongoClient(
  connectionUri: string,
  limits: { connectTimeoutMS: number; socketTimeoutMS: number; maxPoolSize: number },
  network: MongoNetworkOptions = {},
): MongoClient {
  return new MongoClient(connectionUri, {
    serverSelectionTimeoutMS: limits.connectTimeoutMS,
    ...limits,
    minPoolSize: 0,
    ...network,
  })
}
