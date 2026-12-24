import java.io.FileInputStream
import java.util.Base64
import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// The client this app is built for: written by `dart run tool/client.dart use <code>` (see README)
val client = Properties()
val clientFile = rootProject.file("../.client/android.properties")
if (!clientFile.exists()) {
    throw GradleException("No client is chosen. In laundry-user-app run: dart run tool/client.dart use <code>")
}
FileInputStream(clientFile).use { client.load(it) }

// A release must be one client all through: the name, colours and server come in with the Dart settings, the logos,
// icon and app id from the client in place.
val builtFor = (project.findProperty("dart-defines") as String?).orEmpty().split(",").filter { it.isNotEmpty() }
    .map { String(Base64.getDecoder().decode(it)) }
    .firstOrNull { it.startsWith("CLIENT=") }?.removePrefix("CLIENT=")
if (gradle.startParameter.taskNames.any { it.contains("Release") } && builtFor != client["client"]) {
    throw GradleException("Build a release with: dart run tool/client.dart build ${client["client"]} <apk|appbundle>")
}

// Release signing for Google Play (upload key): each client has its own. Its key.properties holds the keystore path
// (beside it, or in android/app), alias and passwords; both stay out of git (see .gitignore). Without it, release
// builds fall back to the debug key: fine for trying the app, but Play rejects bundles signed that way.
val keystoreProperties = Properties()
val keystorePropertiesFile = rootProject.file("../${client["signing"]}")
val hasReleaseKey = keystorePropertiesFile.exists()
if (hasReleaseKey) {
    FileInputStream(keystorePropertiesFile).use { keystoreProperties.load(it) }
}

android {
    namespace = "com.ncleanpos.com"
    compileSdk = 36 // Android 16
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = client["applicationId"] as String
        manifestPlaceholders["appName"] = client["appName"] as String
        minSdk = flutter.minSdkVersion
        targetSdk = 36 // Android 16
        // Version code and name come from `version:` in pubspec.yaml (1.0.0+1 → versionName 1.0.0, versionCode 1).
        // Raise the number after + for every upload to Play.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                keyAlias = keystoreProperties["keyAlias"] as String
                keyPassword = keystoreProperties["keyPassword"] as String
                val name = keystoreProperties["storeFile"] as String
                storeFile = keystorePropertiesFile.resolveSibling(name).takeIf { it.exists() } ?: file(name)
                storePassword = keystoreProperties["storePassword"] as String
            }
        }
    }

    buildTypes {
        release {
            signingConfig = if (hasReleaseKey) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
            isDebuggable = false
            isJniDebuggable = false
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
