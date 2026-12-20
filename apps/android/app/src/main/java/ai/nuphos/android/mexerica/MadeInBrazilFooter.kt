// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private const val AUTHOR_X_URL = "https://x.com/ga_vasques"

@Composable
fun MadeInBrazilFooter(
    textColor: Color,
    linkColor: Color,
    modifier: Modifier = Modifier,
) {
    val uri = LocalUriHandler.current
    Column(
        modifier = modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Text("Made in Brazil", fontSize = 11.sp, lineHeight = 14.sp, color = textColor)
            BrazilFlagMark()
            Text("- por Guilherme Vasques", fontSize = 11.sp, lineHeight = 14.sp, color = textColor)
        }
        Row(
            modifier = Modifier
                .clickable(role = Role.Button) { uri.openUri(AUTHOR_X_URL) }
                .semantics { contentDescription = "X @ga_vasques" }
                .padding(horizontal = 6.dp, vertical = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            XSocialMark(linkColor)
            Text(
                "@ga_vasques",
                fontSize = 11.sp,
                lineHeight = 14.sp,
                fontWeight = FontWeight.SemiBold,
                color = linkColor,
                textDecoration = TextDecoration.Underline,
            )
        }
    }
}

@Composable
private fun BrazilFlagMark() {
    Canvas(Modifier.size(width = 16.dp, height = 11.dp)) {
        drawRoundRect(
            color = Color(0xFF009B3A),
            cornerRadius = CornerRadius(2.dp.toPx(), 2.dp.toPx()),
        )
        val diamond = Path().apply {
            moveTo(size.width * 0.5f, size.height * 0.12f)
            lineTo(size.width * 0.88f, size.height * 0.5f)
            lineTo(size.width * 0.5f, size.height * 0.88f)
            lineTo(size.width * 0.12f, size.height * 0.5f)
            close()
        }
        drawPath(diamond, color = Color(0xFFFFDF00))
        drawCircle(color = Color(0xFF002776), radius = size.height * 0.23f, center = center)
    }
}

@Composable
private fun XSocialMark(color: Color) {
    Canvas(Modifier.size(10.dp)) {
        val stroke = 1.4.dp.toPx()
        drawLine(
            color = color,
            start = Offset(size.width * 0.12f, size.height * 0.10f),
            end = Offset(size.width * 0.88f, size.height * 0.90f),
            strokeWidth = stroke,
            cap = StrokeCap.Round,
        )
        drawLine(
            color = color,
            start = Offset(size.width * 0.88f, size.height * 0.10f),
            end = Offset(size.width * 0.12f, size.height * 0.90f),
            strokeWidth = stroke,
            cap = StrokeCap.Round,
        )
    }
}
