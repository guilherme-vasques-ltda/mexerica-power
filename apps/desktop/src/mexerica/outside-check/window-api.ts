/** What the app may ask of the check of outside text (MEP-1744): the same shape main accepts in `electron/mexerica/outside-check.ts`. */
export type OutsideCheckOp =
  | { kind: 'offer' }
  | { kind: 'state' }
  | { kind: 'enabled'; enabled: boolean }
  | { kind: 'saveKey'; provider: string; key: string }
  | { kind: 'testKey' | 'removeKey'; provider: string }

/** The check of outside text on the person's own keys (MEP-1744). Answers are parsed by the app. */
export type OutsideCheckWindowApi = {
  mexericaOutsideCheck(op: OutsideCheckOp): Promise<unknown>
}
