package ai.nuphos.android.mexerica

internal object McpDeviceBinding {
    private val readScope = Regex("(?:[a-zA-Z0-9_.-]+:)*read")

    fun matchesDevice(
        localId: String, localKey: ByteArray, registeredId: String, registeredKey: ByteArray,
        enrolled: Boolean, unlocked: Boolean,
    ): Boolean = enrolled && unlocked && localId.isNotEmpty() && localId == registeredId &&
        localKey.size == 32 && localKey.any { it.toInt() != 0 } && localKey.contentEquals(registeredKey)

    fun matchesReadScope(approved: List<String>, granted: List<String>, ttl: Int?): Boolean =
        ttl != null && ttl in 1..900 && approved.size in 1..100 && approved.size == granted.size &&
            approved.toSet().size == approved.size && approved.toSet() == granted.toSet() &&
            approved.all { it.length <= 128 && readScope.matches(it) }
}
