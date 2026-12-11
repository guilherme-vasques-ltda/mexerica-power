package ai.nuphos.android.mexerica.privateroom

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.util.Base64

/**
 * This device's vault private key, generated once and kept only in the
 * system-backed encrypted store (the same MasterKey/EncryptedSharedPreferences
 * TokenStore.kt uses). Plaintext never goes to ordinary preferences, logs or
 * telemetry; there is no fallback to plain storage.
 */
class PrivateRoomDeviceKey(context: Context) {
    private val prefs = run {
        val masterKey = MasterKey.Builder(context.applicationContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context.applicationContext,
            FILE,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    /** The stored device identity, creating it on first use. */
    fun loadOrCreate(): Pair<String?, ByteArray> {
        val storedId = prefs.getString(KEY_DEVICE_ID, null)
        val storedKey = prefs.getString(KEY_PRIVATE, null)?.let { Base64.getDecoder().decode(it) }
        if (storedId != null && storedKey != null) return storedId to storedKey
        val (privateKey, _) = VaultCrypto.generateDeviceKey()
        prefs.edit()
            .putString(KEY_DEVICE_ID, storedId)
            .putString(KEY_PRIVATE, Base64.getEncoder().encodeToString(privateKey))
            .apply()
        return storedId to privateKey
    }

    fun publicKeyRaw(privateKey: ByteArray): ByteArray = VaultCrypto.publicKeyFromPrivate(privateKey)

    /** Remember the server device id after POST /vault/devices. */
    fun saveDeviceId(deviceId: String) {
        prefs.edit().putString(KEY_DEVICE_ID, deviceId).apply()
    }

    /** The pinned Bot-computer vault device (deviceId to fingerprint), once the person confirmed it. */
    fun pinnedHost(): Pair<String, String>? {
        val id = prefs.getString(KEY_HOST_DEVICE_ID, null) ?: return null
        val fingerprint = prefs.getString(KEY_HOST_FINGERPRINT, null) ?: return null
        return id to fingerprint
    }

    fun pinHost(deviceId: String, fingerprint: String) {
        prefs.edit().putString(KEY_HOST_DEVICE_ID, deviceId).putString(KEY_HOST_FINGERPRINT, fingerprint).apply()
    }

    fun forget() {
        prefs.edit().remove(KEY_DEVICE_ID).remove(KEY_PRIVATE)
            .remove(KEY_HOST_DEVICE_ID).remove(KEY_HOST_FINGERPRINT).apply()
    }

    companion object {
        private const val FILE = "mexerica.private-room.vault"
        private const val KEY_DEVICE_ID = "vault-device-id"
        private const val KEY_PRIVATE = "vault-private-key"
        private const val KEY_HOST_DEVICE_ID = "host-vault-device-id"
        private const val KEY_HOST_FINGERPRINT = "host-vault-fingerprint"
    }
}
