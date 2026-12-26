import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

/**
 * Release signing, read from an untracked `keystore.properties` at the root.
 *
 * Absent — on a fresh clone, and in CI — the release variant simply builds
 * unsigned rather than failing, so `assembleRelease` stays useful to anyone
 * checking that R8 has not broken something. See CONTRIBUTING.md for the
 * keytool invocation that creates one.
 */
val keystoreProperties = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
val canSignRelease = keystoreProperties.getProperty("storeFile") != null

android {
    namespace = "io.github.whoissaaif.impostor"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "io.github.whoissaaif.impostor"
        minSdk = 30
        targetSdk = 37
        versionCode = 1
        versionName = "1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (canSignRelease) {
            create("release") {
                storeFile = rootProject.file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            optimization {
                enable = true
                packageScope = setOf("androidx.**", "kotlin.**", "kotlinx.**")
            }
            // R8 strips the game down from ~32 MB to ~3 MB. The rules engine is
            // reached only from Compose, so nothing in game/ needs keeping; the
            // serializers in data/ are kept by the rules kotlinx-serialization
            // ships with itself.
            if (canSignRelease) signingConfig = signingConfigs.getByName("release")
        }
    }

    androidResources {
        // Only English ships, so there is no point packaging every AndroidX
        // translation. Word packs are keyed by locale for when that changes.
        localeFilters += "en"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    buildFeatures {
        compose = true
        // The menu shows the version and the updater compares against it.
        buildConfig = true
    }
}

dependencies {
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    testImplementation(libs.junit)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.junit)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    debugImplementation(libs.androidx.compose.ui.tooling)
}