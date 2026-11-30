// AGP 9 compiles Kotlin itself ("built-in Kotlin"): do not add the org.jetbrains.kotlin.android plugin.
plugins {
    id("com.android.application") version "9.5.1" apply false
}
