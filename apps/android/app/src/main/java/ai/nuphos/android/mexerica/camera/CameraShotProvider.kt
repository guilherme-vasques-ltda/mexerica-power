package ai.nuphos.android.mexerica.camera

import androidx.core.content.FileProvider

/** Lets the system camera write the photo it takes (MEP-1285); the image export provider only lends files to read. */
class CameraShotProvider : FileProvider()
