import java.util.Properties

plugins {
    id("com.android.application")
}

// The Quran Lab apps key lives in git-ignored local.properties as QURANLAB_KEY=qlk_v1_...
val localProperties = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) {
        file.inputStream().use { stream -> load(stream) }
    }
}
val quranLabKey: String = localProperties.getProperty("QURANLAB_KEY", "").takeUnless { it.contains("paste_your") } ?: ""

android {
    namespace = "com.hifzai.trial"
    compileSdk = 36

    defaultConfig {
        // The apps key is bound to this id on sdk.quranlab.ai, and the real app will use the same id.
        // Do not add an applicationIdSuffix to debug builds: the key would stop working.
        applicationId = "com.hifzai.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.0.1-phase0"
        buildConfigField("String", "QURANLAB_KEY", "\"$quranLabKey\"")
        ndk {
            // The SDK ships these two for phones (x86_64 is for emulators, which Phase 0 does not use)
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // Pinned: SDK upgrades re-run the whole Phase 0 / harness corpus before they are accepted
    implementation("ai.quranlab:tajweedformer:3.1.5")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
}
