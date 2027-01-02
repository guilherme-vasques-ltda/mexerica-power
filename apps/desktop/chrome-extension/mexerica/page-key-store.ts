import { pageKeyPair } from '../../shared/mexerica/skyberga-chrome-wire.ts'

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Could not read the browser identity'))
  })
}

function finished(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(new Error('Could not save the browser identity'))
  })
}

function browserIdentity(raw: unknown): CryptoKeyPair | null {
  if (!raw || typeof raw !== 'object') return null
  const { privateKey, publicKey } = raw as Partial<CryptoKeyPair>

  return privateKey instanceof CryptoKey &&
    publicKey instanceof CryptoKey &&
    privateKey.type === 'private' &&
    !privateKey.extractable &&
    privateKey.algorithm.name === 'ECDSA' &&
    privateKey.usages.includes('sign') &&
    publicKey.type === 'public' &&
    publicKey.algorithm.name === 'ECDSA' &&
    publicKey.usages.includes('verify')
    ? { privateKey, publicKey }
    : null
}

export async function pageBrowserKey(create: boolean, database = indexedDB) {
  const opening = database.open('mexerica-skyberga-page', 1)

  opening.onupgradeneeded = () => {
    opening.result.createObjectStore('identity')
  }
  const db = await done(opening)

  try {
    const prior: unknown = await done(db.transaction('identity').objectStore('identity').get('key'))

    if (prior !== undefined || !create) return browserIdentity(prior)
    const pair = await pageKeyPair()
    const transaction = db.transaction('identity', 'readwrite')

    transaction.objectStore('identity').add(pair, 'key')
    await finished(transaction)

    return pair
  } finally {
    db.close()
  }
}
