# Накладываем настройки на чистый шаблон cargo tauri android init.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
cargo tauri android init --ci --skip-targets-install
if ($LASTEXITCODE) { throw 'Ошибка инициализации Android' }
$app = 'gen/android/app'
$main = "$app/src/main"
$gradle = Get-Content "$app/build.gradle.kts" -Raw
if (!$gradle.Contains('com.wireguard.android')) {
    $gradle.Replace('compileSdk = 37','compileSdk = 36').Replace('dependencies {', 'dependencies {
    implementation("com.wireguard.android:tunnel:1.0.20260102")').Replace('enable = true','enable = false').Replace('targetSdk = 37','targetSdk = 35') | Set-Content "$app/build.gradle.kts" -Encoding utf8
}
$gradle = Get-Content "$app/build.gradle.kts" -Raw
if (!$gradle.Contains('zxing-android-embedded')) {
    $gradle.Replace('dependencies {','dependencies {
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")') | Set-Content "$app/build.gradle.kts" -Encoding utf8
}
$xml = Get-Content "$main/AndroidManifest.xml" -Raw
if (!$xml.Contains('.WireGuardScanner')) {
    $xml.Replace('<application','<uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <application').Replace('</application>','    <activity android:name=".WireGuardScanner" android:exported="false"
            android:theme="@style/zxing_CaptureTheme" android:stateNotNeeded="true" />
    </application>') | Set-Content "$main/AndroidManifest.xml" -Encoding utf8
}
$xml = Get-Content "$main/AndroidManifest.xml" -Raw
if (!$xml.Contains('ACCESS_NETWORK_STATE')) {
    $xml.Replace('<application','<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <application android:allowBackup="false"').Replace('android:launchMode=', 'android:windowSoftInputMode="adjustResize" android:launchMode=') | Set-Content "$main/AndroidManifest.xml" -Encoding utf8
}
if (!(Select-String -Quiet -SimpleMatch 'android.permission.RECORD_AUDIO' "$main/AndroidManifest.xml")) {
    (Get-Content "$main/AndroidManifest.xml" -Raw).Replace('<application','<uses-permission android:name="android.permission.RECORD_AUDIO" />
    <application') | Set-Content "$main/AndroidManifest.xml" -Encoding utf8
}
# Служба синхронизирует чаты между телефоном и компьютером. Служебное
# уведомление обязательно и использует отдельный тихий канал.
$xml = Get-Content "$main/AndroidManifest.xml" -Raw
if (!$xml.Contains('.ChatService')) {
    $xml.Replace('<application','<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
    <application').Replace('</application>','    <service android:name=".ChatService" android:exported="false"
            android:stopWithTask="false" android:foregroundServiceType="remoteMessaging" />
    </application>') | Set-Content "$main/AndroidManifest.xml" -Encoding utf8
}
$xml = Get-Content "$main/AndroidManifest.xml" -Raw
if (!$xml.Contains('REQUEST_INSTALL_PACKAGES')) {
    $xml.Replace('<application','<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <application') | Set-Content "$main/AndroidManifest.xml" -Encoding utf8
}
$xml = Get-Content "$main/AndroidManifest.xml" -Raw
if (!$xml.Contains('.TelegramService')) {
    $xml.Replace('</application>','    <service android:name=".TelegramService" android:exported="false"
            android:stopWithTask="false" android:foregroundServiceType="remoteMessaging" />
    </application>') | Set-Content "$main/AndroidManifest.xml" -Encoding utf8
}
Copy-Item android/*.kt "$main/java/ru/pim/chat/"
New-Item -ItemType Directory -Force "$main/res/raw" | Out-Null
Copy-Item ui/calls.js "$main/res/raw/calls.js"
Copy-Item android/locked_call.js "$main/res/raw/locked_call.js"
$xml = Get-Content "$main/AndroidManifest.xml" -Raw
if (!$xml.Contains(".DeliveryReceiver")) {
    $xml.Replace('<application','<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <application').Replace('</application>','<receiver android:name=".DeliveryReceiver" android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
        <activity android:name=".IncomingActivity" android:exported="false"
            android:excludeFromRecents="true" android:taskAffinity="ru.pim.chat.incoming"
            android:launchMode="singleTask" android:showWhenLocked="true" android:turnScreenOn="true"
            android:configChanges="orientation|screenSize|smallestScreenSize|keyboardHidden|uiMode"
            android:theme="@android:style/Theme.Material.NoActionBar" />
    </application>') | Set-Content "$main/AndroidManifest.xml" -Encoding utf8
}
Copy-Item android/chat_notice.xml "$main/res/drawable/"
# Обычный и круглый ярлыки используют одни адаптивные слои, форму задаёт лаунчер.
$manifest = "$main/AndroidManifest.xml"
if (!(Select-String -Quiet -SimpleMatch 'android:configChanges="orientation|screenSize|smallestScreenSize|keyboardHidden|uiMode"' $manifest)) {
    (Get-Content $manifest -Raw).Replace('android:name=".IncomingActivity"', 'android:name=".IncomingActivity" android:configChanges="orientation|screenSize|smallestScreenSize|keyboardHidden|uiMode"') | Set-Content $manifest -Encoding utf8
}
$xml = Get-Content $manifest -Raw
$xml = $xml -replace '@mipmap/ic_launcher(_round)?(?=")|@drawable/pim_round(?=")', '@drawable/pim'
Set-Content $manifest $xml -Encoding utf8
Copy-Item android/pim.xml "$main/res/drawable/"
New-Item -ItemType Directory -Force "$main/res/drawable-xxxhdpi" | Out-Null
Copy-Item android/pim_background.png,android/pim_foreground.png "$main/res/drawable-xxxhdpi/"

# HTTP нужен API pim-server. ChatLink проверяет выбранный режим и привязывает запрос к сети.
(Get-Content "$app/build.gradle.kts" -Raw).Replace('["usesCleartextTraffic"] = "false"', '["usesCleartextTraffic"] = "true"') | Set-Content "$app/build.gradle.kts" -Encoding utf8

# Без явных свойств шаблон Gradle подставляет 1.0 даже при версии Cargo 0.x.
$version = [version]((cargo metadata --no-deps --format-version 1 | ConvertFrom-Json).packages[0].version)
$code = $version.Major * 1000000 + $version.Minor * 1000 + $version.Build
"tauri.android.versionCode=$code","tauri.android.versionName=$version" | Set-Content "$app/tauri.properties" -Encoding ascii
# Без фильтра APK принимает и другие ABI, у которых есть WireGuard, но нет Rust-клиента.
$gradle = Get-Content "$app/build.gradle.kts" -Raw
if (!$gradle.Contains('abiFilters.add')) {
    $gradle.Replace('defaultConfig {','defaultConfig {
        ndk { abiFilters.add("arm64-v8a") }') | Set-Content "$app/build.gradle.kts" -Encoding utf8
}
# Продолжение голосового звонка с выключенным экраном после явного ответа.
$xml=Get-Content "$main/AndroidManifest.xml" -Raw
if(!$xml.Contains(".CallService")){
    $xml.Replace('<application','<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <application').Replace('</application>','<service android:name=".CallService" android:exported="false"
        android:stopWithTask="true" android:foregroundServiceType="microphone" />
    </application>') | Set-Content "$main/AndroidManifest.xml" -Encoding utf8
}
