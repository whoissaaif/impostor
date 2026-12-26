package io.github.whoissaaif.impostor.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Fetching the latest release and handing its APK to the system installer.
 *
 * This is the only thing in the app that touches the network, and the only
 * reason it holds the `INTERNET` permission. Before this the app requested no
 * permissions at all — App Info read "No permissions requested" — which was
 * worth something on its own, so nothing here runs unless the person presses
 * "Check for updates". There is no automatic check, no check on launch, and
 * nothing is sent: the request is a plain GET and carries no identifier.
 *
 * `HttpURLConnection` rather than a client library, because one GET and one
 * download do not justify a dependency in a 3 MB app.
 */
class UpdateClient(private val context: Context) {

    private val json = Json { ignoreUnknownKeys = true }

    /**
     * Reads the latest release.
     *
     * A draft is invisible to this endpoint and a pre-release is skipped by it,
     * so what comes back is the latest release a person would see on the
     * releases page.
     */
    suspend fun latest(): Result<Release> = withContext(Dispatchers.IO) {
        runCatching {
            val connection = (URL(LATEST_RELEASE).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                // The documented media type. Without it the API serves a
                // different shape on some paths.
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("User-Agent", USER_AGENT)
            }
            try {
                val code = connection.responseCode
                if (code == HttpURLConnection.HTTP_NOT_FOUND) {
                    error("No release has been published yet")
                }
                if (code !in 200..299) error("GitHub answered $code")
                val body = connection.inputStream.bufferedReader().use { it.readText() }
                json.decodeFromString<Release>(body)
            } finally {
                connection.disconnect()
            }
        }
    }

    /**
     * Downloads an APK into the cache and reports progress.
     *
     * The cache rather than files/: an abandoned half-update is the system's to
     * clear, not something to leave on a phone for ever. Any earlier download
     * is deleted first for the same reason.
     *
     * @param onProgress called with 0..100, or -1 when the server sent no
     *   content length.
     */
    suspend fun download(
        asset: ReleaseAsset,
        onProgress: (Int) -> Unit,
    ): Result<File> = withContext(Dispatchers.IO) {
        runCatching {
            val directory = File(context.cacheDir, "updates").apply {
                deleteRecursively()
                mkdirs()
            }
            val target = File(directory, asset.name.ifBlank { "update.apk" })

            val connection = (URL(asset.downloadUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = TIMEOUT_MS
                readTimeout = DOWNLOAD_TIMEOUT_MS
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", USER_AGENT)
            }
            try {
                if (connection.responseCode !in 200..299) {
                    error("The download answered ${connection.responseCode}")
                }
                val total = connection.contentLengthLong.takeIf { it > 0 } ?: asset.size
                var read = 0L
                var lastReported = -2
                connection.inputStream.use { input ->
                    target.outputStream().use { output ->
                        val buffer = ByteArray(BUFFER)
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            output.write(buffer, 0, n)
                            read += n
                            val percent = if (total > 0) ((read * 100) / total).toInt() else -1
                            // Reported only when it changes, so a 3 MB download
                            // recomposes a hundred times rather than thousands.
                            if (percent != lastReported) {
                                lastReported = percent
                                onProgress(percent)
                            }
                        }
                    }
                }
                if (target.length() == 0L) error("The download was empty")
                target
            } finally {
                connection.disconnect()
            }
        }
    }

    /**
     * Hands the APK to whatever installs packages on this device.
     *
     * This is where "update in the app" ends. The OS shows its own install
     * prompt and there is no way to skip it, which is the point: an app that
     * could replace itself without asking would be a far worse thing than one
     * that cannot.
     *
     * The file is served through a [FileProvider] because a `file://` URI for
     * another process has been refused since Android 7.
     */
    fun install(apk: File): Result<Unit> = runCatching {
        val uri: Uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", apk)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    /** Whether the person has allowed this app to install packages. */
    fun canInstall(): Boolean = context.packageManager.canRequestPackageInstalls()

    /** Opens the one settings page that can grant it. */
    fun requestInstallPermission(): Result<Unit> = runCatching {
        val intent = Intent(
            android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${context.packageName}"),
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
    }

    companion object {
        const val LATEST_RELEASE =
            "https://api.github.com/repos/whoissaaif/impostor/releases/latest"

        /**
         * Generic on purpose. GitHub requires a User-Agent and this one says
         * what the software is without carrying anything about the person
         * running it.
         */
        private const val USER_AGENT = "impostor-app"

        private const val TIMEOUT_MS = 10_000
        private const val DOWNLOAD_TIMEOUT_MS = 30_000
        private const val BUFFER = 16 * 1024
    }
}
