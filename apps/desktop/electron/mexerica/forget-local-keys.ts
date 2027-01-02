// What this device kept beside its Vault key leaves with it: the private notes keys (MEP-501) and
// the Vault key the Vault password opened here (MEP-1017), and what it may release on its own.
import { forgetCloudKeysAuto } from './cloud-keys/store.ts'
import { forgetKeptKeyrings } from './project-notes/key-cache.ts'
import { forgetVaultKey } from './vault-password/local.ts'

export async function forgetLocalKeys(): Promise<void> {
  await Promise.all(
    [forgetKeptKeyrings(), forgetVaultKey(), forgetCloudKeysAuto()].map((one) =>
      one.catch(() => null),
    ),
  )
}
