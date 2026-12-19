package ai.nuphos.android.mexerica.camera

import android.content.Context
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File

/**
 * Where the system camera writes the one photo "Take photo" asks for (MEP-1285). The camera
 * app takes the picture itself, so Mexerica needs no camera permission of its own; the file
 * is copied into the draft like a picked photo and the previous shot is cleared.
 */
object CameraShot {
    fun newUri(context: Context): Uri {
        val directory = File(context.cacheDir, "image-exports/camera")
        directory.listFiles()?.forEach { it.delete() }
        check(directory.isDirectory || directory.mkdirs())
        val file = File(directory, "Photo-${System.currentTimeMillis()}.jpg")
        return FileProvider.getUriForFile(context, "${context.packageName}.imageexports", file)
    }
}
