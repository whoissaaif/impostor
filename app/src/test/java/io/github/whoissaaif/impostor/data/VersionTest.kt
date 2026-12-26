package io.github.whoissaaif.impostor.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Covers the one piece of the updater that can be wrong without anybody
 * noticing: whether one release tag is newer than another.
 *
 * The rest of the updater is a GET and a file write, which a test would only be
 * able to assert against a fake. This is the part where a plausible-looking
 * string comparison quietly breaks at version 1.10.
 */
class VersionTest {

    @Test
    fun `a later version is newer`() {
        assertTrue(Version.isNewer("v1.1", "v1.0"))
        assertTrue(Version.isNewer("2.0", "1.9"))
        assertTrue(Version.isNewer("1.0.1", "1.0"))
    }

    @Test
    fun `the same version is not newer, however it is written`() {
        assertFalse(Version.isNewer("v1.0", "1.0"))
        assertFalse(Version.isNewer("1.0", "1.0.0"))
        assertFalse(Version.isNewer("1.2.0", "1.2"))
        assertFalse(Version.isNewer(" V1.0 ", "1.0"))
    }

    @Test
    fun `an earlier version is not newer`() {
        assertFalse(Version.isNewer("v1.0", "v1.1"))
        assertFalse(Version.isNewer("1.9", "2.0"))
    }

    @Test
    fun `components are compared as numbers, not as text`() {
        // The whole reason this is a function rather than a string compare.
        assertTrue(Version.isNewer("v1.10", "v1.9"))
        assertFalse(Version.isNewer("v1.9", "v1.10"))
        assertTrue(Version.isNewer("v1.0.10", "v1.0.9"))
    }

    @Test
    fun `anything that is not a plain dotted version is refused`() {
        // Refusing to guess is the safe direction: missing an update costs a
        // tap next week, inventing one offers an install of an older build.
        assertFalse(Version.isNewer("v1.0-beta", "1.0"))
        assertFalse(Version.isNewer("latest", "1.0"))
        assertFalse(Version.isNewer("", "1.0"))
        assertFalse(Version.isNewer("v2.0", "nightly"))
        assertNull(Version.parse("v1.0-rc1"))
        assertNull(Version.parse("v"))
    }

    @Test
    fun `parsing keeps the components in order`() {
        assertEquals(listOf(1, 10, 2), Version.parse("v1.10.2"))
        assertEquals(listOf(1), Version.parse("1"))
    }

    @Test
    fun `a release reports the only asset that can be installed`() {
        val release = Release(
            tag = "v1.0",
            assets = listOf(
                ReleaseAsset(name = "app-release.aab", downloadUrl = "https://example/aab"),
                ReleaseAsset(name = "impostor-1.0.apk", downloadUrl = "https://example/apk"),
            ),
        )
        assertEquals("impostor-1.0.apk", release.apk?.name)
        // An AAB cannot be handed to the package installer, so a release that
        // only carries one has nothing this app can offer.
        assertNull(Release(tag = "v1.0", assets = release.assets.take(1)).apk)
        assertNull(Release(tag = "v1.0").apk)
    }
}
