const NETWORK_SUFFIX = /\.(local|lan|home|localdomain|internal)$/i

/** A computer's name as people write it: "MacBook-Pro-de-Ana.local" reads "MacBook Pro de Ana".
 *  Only names that look like a network name change; one the person typed stays as it is. */
export function friendlyComputerName(label: string): string {
  const name = label.trim()

  if (/\s/.test(name) || !(NETWORK_SUFFIX.test(name) || /[-_]/.test(name))) return name
  const words = name.replace(NETWORK_SUFFIX, '').split(/[-_]+/).filter(Boolean)

  return words.length > 0 ? words.join(' ') : name
}
