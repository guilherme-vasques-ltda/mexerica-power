package ai.nuphos.android.mexerica.localcopies

import java.io.File

/** Copies the app makes to attach, share or photograph something. They go with the account that made them. */
object LocalCopies {
    fun erase(filesDir: File, cacheDir: File) {
        listOf(File(filesDir, "chat-attachments"), File(cacheDir, "image-exports"), File(cacheDir, "camera-shots"))
            .forEach { it.deleteRecursively() }
        cacheDir.listFiles { file -> file.name.startsWith("bot-file-") }?.forEach { it.delete() }
    }
}
