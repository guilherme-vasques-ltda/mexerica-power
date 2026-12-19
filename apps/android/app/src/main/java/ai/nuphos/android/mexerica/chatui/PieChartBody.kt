package ai.nuphos.android.mexerica.chatui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ToolCard
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToLong

const val MAX_PIE_SLICES = 12

data class PieSlice(
    val label: String,
    val value: Double,
    val percentage: Double,
)

data class PieChartData(
    val slices: List<PieSlice>,
    val total: Double,
)

private fun labelText(value: JsonValue?): String = when (value) {
    is JsonValue.Str -> value.value
    is JsonValue.Number -> if (abs(value.value - value.value.roundToLong()) < 1e-6) {
        value.value.roundToLong().toString()
    } else {
        value.value.toString()
    }
    is JsonValue.Bool -> value.value.toString()
    else -> ""
}

/**
 * Validates a pie/donut chart payload (1 series, non-negative finite values, positive sum)
 * and groups slices above 12 into [otherLabel]. Returns null when invalid so callers can fall back.
 */
fun buildPieChartData(chart: ToolCard.Chart, otherLabel: String): PieChartData? {
    if (chart.series.size != 1) return null
    val key = chart.series.first().first
    val entries = mutableListOf<Pair<String, Double>>()
    var total = 0.0
    for (row in chart.rows) {
        val value = row[key]?.numberValue ?: return null
        if (!value.isFinite() || value < 0.0) return null
        val label = labelText(row[chart.xKey]).trim().ifEmpty { "—" }
        entries.add(label to value)
        total += value
    }
    if (total <= 0.0) return null
    entries.sortByDescending { it.second }

    val grouped = if (entries.size > MAX_PIE_SLICES) {
        val head = entries.take(MAX_PIE_SLICES - 1)
        val tailSum = entries.drop(MAX_PIE_SLICES - 1).sumOf { it.second }
        head + (otherLabel to tailSum)
    } else {
        entries
    }

    val slices = grouped.map { (label, value) ->
        val pct = ((value / total) * 1000.0).roundToLong() / 10.0
        PieSlice(label = label, value = value, percentage = pct)
    }
    return PieChartData(slices = slices, total = total)
}

private fun formatPieTotal(value: Double): String =
    if (abs(value - value.roundToLong()) < 1e-6) value.roundToLong().toString()
    else "%.2f".format(java.util.Locale.US, value).trimEnd('0').trimEnd('.')

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PieChartBody(
    data: PieChartData,
    isDonut: Boolean,
    modifier: Modifier = Modifier,
) {
    val dark = ai.nuphos.android.ui.theme.LocalDarkTheme.current
    val palette = listOf(
        if (dark) ai.nuphos.android.ui.theme.BrandTextDark else ai.nuphos.android.ui.theme.BrandTextLight,
        MaterialTheme.colorScheme.primary,
        if (dark) ai.nuphos.android.ui.theme.SuccessDark else ai.nuphos.android.ui.theme.SuccessLight,
        if (dark) ai.nuphos.android.ui.theme.WarningDark else ai.nuphos.android.ui.theme.WarningLight,
        if (dark) ai.nuphos.android.ui.theme.DangerDark else ai.nuphos.android.ui.theme.DangerLight,
        MaterialTheme.colorScheme.secondary,
    ) + IosColor.chartSeries
    val muted = LocalMuted.current
    val surfaceColor = MaterialTheme.colorScheme.surface

    Column(modifier, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            contentAlignment = Alignment.Center,
        ) {
            Canvas(Modifier.fillMaxSize().testTag("pie-chart-canvas")) {
                val diameter = min(size.width, size.height) * 0.86f
                val topLeft = Offset((size.width - diameter) / 2f, (size.height - diameter) / 2f)
                val arcSize = Size(diameter, diameter)
                var startAngle = -90f
                val gap = if (data.slices.size > 1) 1.2f else 0f

                data.slices.forEachIndexed { index, slice ->
                    val sweep = (slice.value / data.total * 360.0).toFloat()
                    val color = palette[index % palette.size]
                    if (isDonut) {
                        val strokeWidth = diameter * 0.22f
                        val inset = strokeWidth / 2f
                        drawArc(
                            color = color,
                            startAngle = startAngle + gap / 2f,
                            sweepAngle = (sweep - gap).coerceAtLeast(0.5f),
                            useCenter = false,
                            topLeft = Offset(topLeft.x + inset, topLeft.y + inset),
                            size = Size(diameter - strokeWidth, diameter - strokeWidth),
                            style = Stroke(width = strokeWidth),
                        )
                    } else {
                        drawArc(
                            color = color,
                            startAngle = startAngle,
                            sweepAngle = sweep,
                            useCenter = true,
                            topLeft = topLeft,
                            size = arcSize,
                        )
                        if (data.slices.size > 1) {
                            drawArc(
                                color = surfaceColor,
                                startAngle = startAngle,
                                sweepAngle = sweep,
                                useCenter = true,
                                topLeft = topLeft,
                                size = arcSize,
                                style = Stroke(width = 1.5.dp.toPx()),
                            )
                        }
                    }
                    startAngle += sweep
                }
            }
            if (isDonut) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = stringResource(R.string.mexerica_chart_total),
                        style = IosText.caption2,
                        color = muted,
                    )
                    Text(
                        text = formatPieTotal(data.total),
                        style = IosText.subheadline.copy(fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"),
                    )
                }
            }
        }
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            data.slices.forEachIndexed { index, slice ->
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Box(
                        Modifier
                            .size(8.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(palette[index % palette.size]),
                    )
                    Text(
                        text = slice.label,
                        style = IosText.caption2,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = "${slice.percentage}%",
                        style = IosText.caption2.copy(fontFeatureSettings = "tnum"),
                        color = muted,
                    )
                }
            }
        }
    }
}
