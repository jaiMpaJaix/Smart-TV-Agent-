import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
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
    namespace = "com.auracast.remote"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.auracast.remote"
        minSdk = 26
        targetSdk = 34
        versionCode = 6
        versionName = "4.1.0"

        val webUrl = resolveConfig("AURACAST_WEB_URL")
        buildConfigField("String", "AURACAST_WEB_URL", "\"$webUrl\"")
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
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.browser:browser:1.8.0")
}
