package ai.nuphos.android.mexerica.camera

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.result.contract.ActivityResultContract
import androidx.core.content.FileProvider
import java.io.File

/**
 * "Take photo" (MEP-1285): the system camera writes one photo, which joins the draft like a picked one.
 * The camera app takes the picture itself, so Mexerica needs no camera permission of its own.
 */
object CameraShot {
    /** The shot the camera is writing. Kept here, not in the composer's state, which the camera's round trip can reset. */
    private var pending: Pair<Uri, File>? = null
    private var preview: Bitmap? = null

    /** The system camera, told where to write and allowed to write there. */
    object Capture : ActivityResultContract<Uri, Boolean>() {
        override fun createIntent(context: Context, input: Uri): Intent =
            Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, input)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                .apply { clipData = ClipData.newRawUri("", input) }

        override fun parseResult(resultCode: Int, intent: Intent?): Boolean {
            preview = intent?.extras?.getParcelable("data", Bitmap::class.java)
            return resultCode == Activity.RESULT_OK
        }
    }

    fun newUri(context: Context): Uri {
        val directory = File(context.cacheDir, "camera-shots")
        directory.listFiles()?.forEach { it.delete() }
        check(directory.isDirectory || directory.mkdirs())
        val file = File(directory, "Photo-${System.currentTimeMillis()}.jpg")
        preview = null
        return FileProvider.getUriForFile(context, "${context.packageName}.camerashot", file).also { pending = it to file }
    }

    /**
     * The photo the camera just took, once; null when it was cancelled or never started. A camera app that
     * left only its small preview, not the full photo, still gives that preview rather than nothing.
     */
    fun take(): Uri? {
        val (uri, file) = pending ?: return null
        pending = null
        val small = preview.also { preview = null }
        if (file.length() == 0L && small != null) file.outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 95, it) }
        return uri.takeIf { file.length() > 0 }
    }
}
