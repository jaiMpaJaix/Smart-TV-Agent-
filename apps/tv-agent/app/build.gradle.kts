import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) {
        file.inputStream().use { load(it) }
    }
}

fun resolveConfig(key: String, defaultValue: String = ""): String {
    return (System.getenv(key) ?: localProps.getProperty(key) ?: defaultValue)
        .trim()
        .removeSuffix("/")
}

android {
    namespace = "com.auracast.tvagent"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.auracast.tvagent"
        minSdk = 29
        targetSdk = 34
        versionCode = 5
        versionName = "2.1.0"

        buildConfigField(
            "String",
            "AURACAST_WEB_URL",
            "\"${resolveConfig("AURACAST_WEB_URL")}\""
        )
        buildConfigField(
            "String",
            "AURACAST_SUPABASE_URL",
            "\"${resolveConfig("AURACAST_SUPABASE_URL")}\""
        )
        buildConfigField(
            "String",
            "AURACAST_SUPABASE_ANON_KEY",
            "\"${resolveConfig("AURACAST_SUPABASE_ANON_KEY")}\""
        )
    }

    signingConfigs {
        create("release") {
            val customPath = resolveConfig("AURACAST_KEYSTORE_PATH")
            val keystoreFile = if (customPath.isNotBlank()) {
                file(customPath)
            } else {
                rootProject.file("../signing/auracast-release.p12")
            }
            storeFile = keystoreFile
            storeType = resolveConfig("AURACAST_KEYSTORE_TYPE", "PKCS12")
            storePassword = resolveConfig("AURACAST_KEYSTORE_PASSWORD", "auracast2026")
            keyAlias = resolveConfig("AURACAST_KEY_ALIAS", "auracast")
            keyPassword = resolveConfig("AURACAST_KEY_PASSWORD", "auracast2026")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.activity:activity-compose:1.9.3")

    // Jetpack Compose + TV Leanback Material
    val composeBom = platform("androidx.compose:compose-bom:2024.10.01")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.tv:tv-material:1.0.0")

    // Encrypted local token storage
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    // Coroutines & JSON Serialization
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")

    // HTTP client for pairing, heartbeat, ICE servers
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    // Supabase Realtime (Broadcast & Presence)
    implementation(platform("io.github.jan-tennert.supabase:bom:3.0.2"))
    implementation("io.github.jan-tennert.supabase:realtime-kt")
    implementation("io.ktor:ktor-client-okhttp:3.0.1")

    // WebRTC Android (GetStream)
    implementation("io.getstream:stream-webrtc-android:1.2.2")

    // QR Code generator for pairing screen
    implementation("com.google.zxing:core:3.5.3")
}
