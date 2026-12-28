import java.util.Base64

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val lockedConfigurations = setOf(
    "debugRuntimeClasspath",
    "releaseRuntimeClasspath",
    "debugUnitTestRuntimeClasspath",
    "releaseUnitTestRuntimeClasspath"
)

configurations.configureEach {
    if (name in lockedConfigurations) {
        resolutionStrategy.activateDependencyLocking()
    }
}

// کلید debug ثابت (محرمانه نیست و فقط برای debug است): بدون آن، هر ساخت در CI کلید تازه‌ای می‌سازد
// و اثر انگشت SHA1 عوض می‌شود (مجوز نقشه به آن وابسته است). هرگز برای release استفاده نشود.
val debugKeystoreB64 = file("debug-keystore.b64")
val debugKeystore = File(projectDir, "build/debug.keystore")
if (debugKeystoreB64.exists()) {
    try {
        debugKeystore.parentFile.mkdirs()
        debugKeystore.writeBytes(Base64.getMimeDecoder().decode(debugKeystoreB64.readText()))
    } catch (e: Exception) {
        logger.warn("debug keystore could not be prepared: ${e.message}")
    }
}

android {
    namespace = "ir.dorehami.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "ir.dorehami.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    signingConfigs {
        getByName("debug") {
            if (debugKeystore.exists()) {
                storeFile = debugKeystore
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
    }

    buildTypes {
        debug { applicationIdSuffix = ".debug" }
        release { isMinifyEnabled = false }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true }
    sourceSets["main"].java.srcDirs("src/main/kotlin")
}

dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation(platform("androidx.compose:compose-bom:2024.10.01"))
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    testImplementation("junit:junit:4.13.2")
}
