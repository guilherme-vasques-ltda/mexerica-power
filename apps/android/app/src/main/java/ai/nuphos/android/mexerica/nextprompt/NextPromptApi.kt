package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.JsonValue

internal typealias NextPromptRequest = suspend (String, String, String, List<Pair<String, String>>, JsonValue?) -> String

suspend fun updateNextPromptGeneration(
    token: String, teamId: String, sessionId: String, capability: NextPromptCapability?,
    enabled: Boolean, request: NextPromptRequest = { method, path, auth, query, body -> AgentChatApi.send(method, path, auth, query, body) },
): Boolean {
    if (capability?.mayChangeGeneration != true) return false
    val id = NuphosApi.requirePathId(sessionId)
    val raw = request(
        "PUT", "agent/conversations/$id/next-prompt", token, listOf("teamId" to teamId),
        JsonValue.Obj(mapOf("generationEnabled" to JsonValue.Bool(enabled))),
    )
    val reply = JsonValue.parse(raw) ?: throw NuphosApi.Failure.InvalidResponse
    if (reply["version"]?.numberValue != 1.0 || reply["generationEnabled"]?.boolValue != enabled)
        throw NuphosApi.Failure.InvalidResponse
    return true
}
