/** What main sends to the server for one named operation. */
export type ProjectHttpRequest = {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  body?: unknown
}
