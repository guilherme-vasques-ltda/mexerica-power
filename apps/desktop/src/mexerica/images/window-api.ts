/** What the app may ask of images (MEP-1599): the same shape main accepts in `electron/mexerica/images.ts`. */
export type ImageOp =
  | { kind: 'offer' | 'state' | 'testKey' | 'removeKey' }
  | { kind: 'saveKey'; key: string }
  | { kind: 'bot'; botId: string; allowed: boolean }
  | { kind: 'order' | 'cancel'; orderId: string }
  | { kind: 'confirm'; orderId: string; digest: string }
  | { kind: 'grants' }
  | { kind: 'grant'; teamId: string; sessionId: string }
  | { kind: 'setGrant'; teamId: string; sessionId: string; allowed: boolean }
  | { kind: 'batch' | 'refuseBatch'; batchId: string }
  | { kind: 'approveBatch'; batchId: string; digest: string }

/** One image from a text on the person's own fal.ai key (MEP-1599). Answers are parsed by the app. */
export type ImagesWindowApi = {
  mexericaImages(op: ImageOp): Promise<unknown>
}
