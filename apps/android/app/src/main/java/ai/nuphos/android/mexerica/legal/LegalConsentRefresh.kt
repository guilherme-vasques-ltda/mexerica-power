package ai.nuphos.android.mexerica.legal

import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow

internal object LegalConsentRefresh {
    private val events = MutableSharedFlow<String>(
        extraBufferCapacity = 1,
        onBufferOverflow = BufferOverflow.DROP_OLDEST,
    )
    val notices = events.asSharedFlow()

    fun onForbidden(token: String, body: String) {
        if (JsonValue.parse(body)?.get("error")?.get("code")?.stringValue == "legal_consent_required") {
            events.tryEmit(token)
        }
    }
}
