package ai.nuphos.android.mexerica.pages

import ai.nuphos.android.R
import ai.nuphos.android.model.PublicationReview
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource

@Composable
internal fun PublicationReviewNotice(review: PublicationReview?) {
    val label = when (review?.status) {
        "pending" -> R.string.publication_review_pending
        "approved" -> R.string.publication_review_approved
        "rejected" -> R.string.publication_review_rejected
        else -> return
    }
    val reason = if (review?.status == "rejected") when (review.reason) {
        "unsafe_preview" -> R.string.publication_review_unsafe
        "offensive_content" -> R.string.publication_review_offensive
        "private_information" -> R.string.publication_review_private
        else -> null
    } else null
    val text = stringResource(label)
    Text(if (reason == null) text else "$text · ${stringResource(reason)}",
        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}
