import java.util.Base64

val stagingApiBase = providers.gradleProperty("DORAHAMI_STAGING_API_BASE").orElse("").get().trimEnd('/')
val stagingApiBaseLiteral = "\"\${stagingApiBase.replace("\\", "\\\\").replace("\"", "\\\"")}\""

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// کلید debug ثابت (محرمانه نیست و فقط برای debug/staging است): هرگز برای release استفاده نشود.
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
        versionCode = 9
        versionName = "0.8.0"

        // پیش‌فرض حفظ‌شده برای buildهای فعلی؛ variant استیجینگ مقدار مجزای خود را می‌گیرد.
        buildConfigField("String", "DOREHAMI_API_BASE", "\"https://api.dorehami405.ir\"")
        buildConfigField("boolean", "DOREHAMI_USE_FAKE_CHAT", "true")
        buildConfigField("boolean", "DOREHAMI_USE_CHAT_API", "false")
        buildConfigField("boolean", "DOREHAMI_USE_STORIES_API", "false")
        buildConfigField("boolean", "DOREHAMI_USE_FRIENDS_API", "false")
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

        release {
            isMinifyEnabled = false
            buildConfigField("boolean", "DOREHAMI_USE_FAKE_CHAT", "false")
        }

        create("staging") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".staging"
            versionNameSuffix = "-staging"
            signingConfig = signingConfigs.getByName("debug")
            isDebuggable = true
            isMinifyEnabled = false

            // آدرس فقط از Gradle property می‌آید؛ هیچ URL عملیاتی در کد یا secret ذخیره نمی‌شود.
            buildConfigField("String", "DOREHAMI_API_BASE", stagingApiBaseLiteral)
            buildConfigField("boolean", "DOREHAMI_USE_FAKE_CHAT", "false")
            buildConfigField("boolean", "DOREHAMI_USE_CHAT_API", "false")
            buildConfigField("boolean", "DOREHAMI_USE_STORIES_API", "false")
            buildConfigField("boolean", "DOREHAMI_USE_FRIENDS_API", "false")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    sourceSets["main"].java.srcDirs("src/main/kotlin")
}

val validateStagingApiBase = tasks.register("validateStagingApiBase") {
    doLast {
        val configured = providers.gradleProperty("DORAHAMI_STAGING_API_BASE").orNull?.trim().orEmpty()
        val uri = runCatching { java.net.URI(configured) }.getOrNull()
        require(
            uri != null &&
                uri.scheme.equals("https", ignoreCase = true) &&
                !uri.host.isNullOrBlank() &&
                uri.rawUserInfo == null &&
                uri.rawQuery == null &&
                uri.rawFragment == null &&
                (uri.path.isNullOrBlank() || uri.path == "/")
        ) {
            "Set DORAHAMI_STAGING_API_BASE to an HTTPS origin only (no credentials, path, query or fragment)."
        }
        require(!uri!!.host.equals("api.dorehami405.ir", ignoreCase = true)) {
            "The staging build must never target the production API host."
        }
    }
}

tasks.configureEach {
    if (name == "preStagingBuild") dependsOn(validateStagingApiBase)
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
