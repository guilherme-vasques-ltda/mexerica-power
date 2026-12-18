package ai.nuphos.android.mexerica.chatui

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ToolCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class PieChartTest {
    private fun makeChart(
        type: String,
        series: List<Pair<String, String>> = listOf("value" to "Value"),
        rows: List<Map<String, JsonValue>>,
    ) = ToolCard.Chart(
        id = "c1",
        type = type,
        title = "Share by channel",
        description = null,
        xKey = "channel",
        series = series,
        rows = rows,
    )

    @Test
    fun buildsValidPieAndDonutSlicesSortedDescending() {
        val chart = makeChart(
            type = "donut",
            rows = listOf(
                mapOf("channel" to JsonValue.Str("Direct"), "value" to JsonValue.Number(20.0)),
                mapOf("channel" to JsonValue.Str("Organic"), "value" to JsonValue.Number(80.0)),
            ),
        )
        val data = buildPieChartData(chart, "Other")
        assertNotNull(data)
        assertEquals(100.0, data!!.total, 1e-6)
        assertEquals("Organic", data.slices.first().label)
        assertEquals(80.0, data.slices.first().percentage, 1e-6)
    }

    @Test
    fun rejectsMultiSeriesOrNegativeValuesSoBarFallbackCanRun() {
        val multiSeries = makeChart(
            type = "pie",
            series = listOf("a" to "A", "b" to "B"),
            rows = listOf(mapOf("channel" to JsonValue.Str("X"), "a" to JsonValue.Number(5.0), "b" to JsonValue.Number(2.0))),
        )
        assertNull(buildPieChartData(multiSeries, "Other"))

        val negative = makeChart(
            type = "pie",
            rows = listOf(
                mapOf("channel" to JsonValue.Str("A"), "value" to JsonValue.Number(10.0)),
                mapOf("channel" to JsonValue.Str("B"), "value" to JsonValue.Number(-1.0)),
            ),
        )
        assertNull(buildPieChartData(negative, "Other"))
    }

    @Test
    fun groupsSlicesBeyondTwelveIntoOther() {
        val rows = (1..15).map { i ->
            mapOf("channel" to JsonValue.Str("Ch $i"), "value" to JsonValue.Number(i.toDouble()))
        }
        val data = buildPieChartData(makeChart(type = "pie", rows = rows), "Other")
        assertNotNull(data)
        assertEquals(MAX_PIE_SLICES, data!!.slices.size)
        assertEquals("Other", data.slices.last().label)
        assertEquals(10.0, data.slices.last().value, 1e-6)
    }
}
