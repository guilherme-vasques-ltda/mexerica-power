package ai.nuphos.android.mexerica.berga

import ai.nuphos.android.data.JsonValue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BergaCrashContractTest {
    @Test fun interruptedStepOffersItsOriginalTaskWithoutChangingOtherAttention() {
        val data = """{"items":[{"sessionId":"original-task","title":"Some item","status":"attention"},
                    {"sessionId":"approval-task","title":"Approval","status":"attention"}],
            "requests":[
              {"id":"r1","status":"running","originSessionId":"origin-chat","steps":[
                {"status":"failed","reasonCode":"run_crashed","canOpenInterruptedTask":true,"sessionId":"original-task","title":"Review the outline"},
                {"status":"failed","reasonCode":"run_crashed","canOpenInterruptedTask":true},
                {"status":"failed","reasonCode":"run_crashed","canOpenInterruptedTask":true,"sessionId":".."},
                {"status":"failed","reasonCode":"run_crashed","canOpenInterruptedTask":1,"sessionId":"invalid-marker"},
                {"status":"failed","reasonCode":"run_crashed","sessionId":"older-server"},
                {"status":"failed","reasonCode":"stalled_after_retry","sessionId":"stalled-task"},
                {"status":"running","reasonCode":"run_crashed","sessionId":"already-running"}]},
              {"id":"r2","status":"stopped","steps":[{"status":"failed","reasonCode":"run_crashed","sessionId":"stopped-task"}]},
              {"id":"r3","status":"running","pause":{"state":"paused"},
               "steps":[{"status":"failed","reasonCode":"run_crashed","sessionId":"paused-task"}]}]}"""

        val waiting = BergaContract.parseTower(JsonValue.parse(data))

        assertEquals(2, waiting.attention.size)
        assertEquals(listOf("Review the outline"), waiting.attention.filter { it.sessionId == "original-task" }.map { it.title })
        assertTrue(waiting.attention.any { it.sessionId == "approval-task" })
    }
}
