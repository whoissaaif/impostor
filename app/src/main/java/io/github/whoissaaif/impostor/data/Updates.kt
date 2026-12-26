package io.github.whoissaaif.impostor.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Comparing two release tags.
 *
 * Kept pure and separate from the fetching so it can be unit-tested without a
 * network: "is v1.10 newer than v1.9" is exactly the kind of thing that is
 * quietly wrong for a year if nothing asserts it.
 */
object Version {

    /**
     * Whether [candidate] names a later version than [current].
     *
     * Both may carry a leading `v`. Shorter is padded with zeros, so 1.2 and
     * 1.2.0 are the same version rather than one being newer.
     *
     * Anything that is not a dotted run of numbers returns false. Refusing to
     * guess is the safe direction: the cost of missing an update is a tap on
     * "check" next week, while the cost of inventing one is an install prompt
     * for a build that is older than the one already on the phone.
     */
    fun isNewer(candidate: String, current: String): Boolean {
        val new = parse(candidate) ?: return false
        val old = parse(current) ?: return false
        for (i in 0 until maxOf(new.size, old.size)) {
            val a = new.getOrElse(i) { 0 }
            val b = old.getOrElse(i) { 0 }
            if (a != b) return a > b
        }
        return false
    }

    /** `v1.10.2` to [1, 10, 2]; null when it is not a plain dotted version. */
    fun parse(tag: String): List<Int>? {
        val trimmed = tag.trim().removePrefix("v").removePrefix("V")
        if (trimmed.isEmpty()) return null
        val parts = trimmed.split('.')
        return parts.map { part -> part.toIntOrNull() ?: return null }
            .takeIf { it.isNotEmpty() }
    }
}

/** One file attached to a release. */
@Serializable
data class ReleaseAsset(
    val name: String = "",
    @SerialName("browser_download_url") val downloadUrl: String = "",
    val size: Long = 0,
)

/**
 * The fields of a GitHub release this app reads, and no more.
 *
 * `ignoreUnknownKeys` does the rest of the work: the real payload is about
 * ninety fields, and naming them would be ninety chances to break on a schema
 * change that has nothing to do with us.
 */
@Serializable
data class Release(
    @SerialName("tag_name") val tag: String = "",
    val name: String = "",
    val body: String = "",
    @SerialName("html_url") val url: String = "",
    val draft: Boolean = false,
    val prerelease: Boolean = false,
    val assets: List<ReleaseAsset> = emptyList(),
) {
    /**
     * The APK to install, or null when the release has none.
     *
     * A release can carry an AAB, source archives and checksums; only an APK
     * can be handed to the package installer. The `-release` name is not
     * required, so the first APK wins.
     */
    val apk: ReleaseAsset?
        get() = assets.firstOrNull { it.name.endsWith(".apk", ignoreCase = true) }
}

/** Where a check got to. One of these is on screen at any time. */
sealed interface UpdateStatus {

    /** Nothing asked for yet. The app makes no network call until it is. */
    data object Idle : UpdateStatus

    data object Checking : UpdateStatus

    /** Checked, and this build is the latest. */
    data class UpToDate(val version: String) : UpdateStatus

    /** A newer release exists. [asset] is null when it carries no APK. */
    data class Available(val release: Release, val asset: ReleaseAsset?) : UpdateStatus

    /** Downloading, 0..100, or -1 when the server sent no length. */
    data class Downloading(val percent: Int) : UpdateStatus

    /**
     * Downloaded and handed to the system installer.
     *
     * The OS shows its own install prompt and it cannot be skipped, so this is
     * as far as the app gets. "Update itself" means fetching the APK and
     * passing it on, never a silent install.
     */
    data object Handed : UpdateStatus

    data class Failed(val reason: String) : UpdateStatus
}
