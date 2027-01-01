export function permitsModeRequest(manual: boolean, method: string) {
  return manual || method === 'GET' || method === 'HEAD'
}
