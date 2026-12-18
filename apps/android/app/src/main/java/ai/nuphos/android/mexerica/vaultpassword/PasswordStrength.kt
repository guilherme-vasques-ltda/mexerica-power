package ai.nuphos.android.mexerica.vaultpassword

/**
 * How strong a Vault password looks (MEP-1017), for the meter only, as Desktop's
 * `src/mexerica/vault-password/strength.ts`: length counts most, then variety; a repeated or common
 * pattern counts as weak. The server never sees the password, so this is the one place that asks for a strong one.
 */
object PasswordStrength {
    private val COMMON = Regex("(1234|abcd|qwer|asdf|senha|password|mexerica|0000|1111|aaaa)", RegexOption.IGNORE_CASE)
    private val KINDS = listOf(Regex("[a-z]"), Regex("[A-Z]"), Regex("\\d"), Regex("[^A-Za-z0-9\\s]"), Regex("\\s"))

    /** 0 too short, 1 weak, 2 fair, 3 good, 4 strong; length in UTF-16 units, as Desktop counts. */
    fun of(password: String): Int {
        val length = password.length
        if (length < VaultPasswordCrypto.MIN_PASSWORD_LENGTH) return 0
        val kinds = KINDS.count { it.containsMatchIn(password) }
        val distinct = password.lowercase().codePoints().distinct().count()
        var score = 1
        if (length >= 16) score++
        if (length >= 20) score++
        if (kinds >= 3) score++
        if (distinct < length / 3.0 || COMMON.containsMatchIn(password)) score = minOf(score, 1)
        return minOf(score, 4)
    }

    /** The password may be used: long enough, and not weak. */
    fun strongEnough(password: String) = of(password) >= 2
}
