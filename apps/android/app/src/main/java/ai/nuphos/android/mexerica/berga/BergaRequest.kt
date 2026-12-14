package ai.nuphos.android.mexerica.berga

import ai.nuphos.android.data.JsonValue

enum class BergaAction(val path: String) { Pause("pause"), Resume("resume"), Stop("stop") }
enum class RequestState { Running, Pausing, Paused }

data class BergaRequest(
    val id: String, val title: String, val state: RequestState, val revision: Long,
    val done: Int, val total: Int, val pending: Int, val starting: Int, val running: Int,
    val waiting: Int, val uncertain: Int,
) {
    fun allows(action: BergaAction) = when (action) {
        BergaAction.Pause -> state == RequestState.Running && pending > 0
        BergaAction.Resume -> state != RequestState.Running
        BergaAction.Stop -> true
    }
}

internal fun parseBergaRequest(raw: JsonValue): BergaRequest? {
    val id = raw["id"]?.stringValue?.takeIf(BergaContract::validId) ?: return null
    val pause = raw["pause"] ?: return null
    if (id == "." || id == ".." || raw["canStop"]?.boolValue != true ||
        raw["status"]?.stringValue != "running" || pause["id"]?.stringValue != id) return null
    val state = when (pause["state"]?.stringValue) {
        "running" -> RequestState.Running
        "pausing" -> RequestState.Pausing
        "paused" -> RequestState.Paused
        else -> return null
    }
    val steps = raw["steps"]?.arrayValue?.takeIf { it.isNotEmpty() } ?: return null
    val done = steps.count { it["status"]?.stringValue in setOf("done", "ready") }
    val revision = pause["revision"]?.numberValue?.takeIf { it in 0.0..9007199254740991.0 && it % 1.0 == 0.0 } ?: return null
    fun count(key: String) = pause[key]?.numberValue?.takeIf { it in 0.0..steps.size.toDouble() && it % 1.0 == 0.0 }?.toInt()
    val pending = count("pendingCount") ?: return null
    val starting = count("startingCount") ?: return null
    val running = count("runningCount") ?: return null
    val waiting = count("waitingCount") ?: return null
    val uncertain = count("uncertainCount") ?: return null
    val live = starting + running + waiting + uncertain
    if (done + live + pending > steps.size || state == RequestState.Paused && live != 0 ||
        state == RequestState.Pausing && live == 0) return null
    return BergaRequest(id, raw["title"]?.stringValue.orEmpty(), state, revision.toLong(),
        done, steps.size, pending, starting, running, waiting, uncertain)
}
