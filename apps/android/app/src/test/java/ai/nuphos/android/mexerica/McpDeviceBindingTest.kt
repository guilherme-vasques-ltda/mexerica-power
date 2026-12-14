package ai.nuphos.android.mexerica

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import java.io.File

class McpDeviceBindingTest {
    @Test fun sharedVectors() {
        val root = generateSequence(File(System.getProperty("user.dir")).absoluteFile) { it.parentFile }
            .first { File(it, "apps/desktop").isDirectory }
        val path = "apps/desktop/electron/mexerica/mcp-login/binding-vectors.json"
        val vectors = Json.parseToJsonElement(File(root, path).readText()).jsonObject
        val expected = vectors.getValue("expected").jsonObject
        for (item in vectors.getValue("cases").jsonArray) {
            val row = expected + item.jsonObject.getValue("change").jsonObject
            val key = ByteArray(32) { 1 }
            val registered = if (row.getValue("ownKey").jsonPrimitive.boolean) key else ByteArray(32) { 2 }
            val current = McpDeviceBinding.matchesDevice(
                expected.getValue("deviceId").jsonPrimitive.content, key,
                row.getValue("deviceId").jsonPrimitive.content, registered,
                row.getValue("enrolled").jsonPrimitive.boolean, row.getValue("unlocked").jsonPrimitive.boolean,
            )
            val accepted = current && McpDeviceBinding.matchesReadScope(
                row.getValue("approved").jsonArray.map { it.jsonPrimitive.content },
                row.getValue("granted").jsonArray.map { it.jsonPrimitive.content },
                row.getValue("ttl").jsonPrimitive.intOrNull,
            )
            assertEquals(item.jsonObject.getValue("allowed").jsonPrimitive.boolean, accepted)
        }
        assertFalse(McpDeviceBinding.matchesDevice("a", byteArrayOf(), "a", byteArrayOf(), true, true))
    }
}
