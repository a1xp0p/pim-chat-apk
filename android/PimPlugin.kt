package ru.pim.chat

import android.app.Activity
import android.Manifest
import android.content.pm.PackageManager
import android.util.Base64
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import org.json.JSONObject
import android.content.Intent
import android.net.VpnService
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.wireguard.config.Config
import com.journeyapps.barcodescanner.ScanOptions
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.util.concurrent.Executors

@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "mic"),
    Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "alerts")])
class PimPlugin(private val host: Activity) : Plugin(host) {
    @Command
    fun callService(invoke:Invoke) {
        try {
            val service=Intent(host,CallService::class.java)
            val mode=invoke.getArgs().getString("mode")
            if (IncomingActivity.inCall) {
                if (mode == "stop") return invoke.resolve(JSObject())
                error("Звонок уже идёт")
            }
            if(mode=="speaker" || mode=="normal"){
                val audio=host.getSystemService(android.media.AudioManager::class.java)
                if(android.os.Build.VERSION.SDK_INT>=31){
                    if(mode=="speaker")check(audio.setCommunicationDevice(audio.availableCommunicationDevices.first {
                        it.type==android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                    })) else audio.clearCommunicationDevice()
                }else {
                    @Suppress("DEPRECATION")
                    audio.isSpeakerphoneOn=mode=="speaker"
                }
            }else if(mode=="start") {
                check(host.checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)
                host.startForegroundService(service)
            } else host.stopService(service)
            invoke.resolve(JSObject())
        } catch (_:Exception){invoke.reject("Откройте PIM и разрешите микрофон")}
    }
    private val signaling=Executors.newSingleThreadExecutor()
    private val worker = Executors.newSingleThreadExecutor()
    // Недоступный GitHub не должен задерживать вход, обмен сообщениями и VPN.
    private val updates = Executors.newSingleThreadExecutor()
    private var offered: Releases.Apk? = null

    @Command
    fun latestRelease(invoke: Invoke) {
        updates.execute {
            try {
                val apk = Releases.latest()
                offered = apk
                invoke.resolve(JSObject().apply { put("tag",apk.tag); put("size",apk.size) })
            } catch (_: Exception) {
                invoke.reject("Не удалось проверить обновления. Проверьте доступ к GitHub.")
            }
        }
    }

    @Command
    fun installUpdate(invoke: Invoke) {
        if (!host.packageManager.canRequestPackageInstalls()) {
            try {
                val settings = Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    android.net.Uri.parse("package:${host.packageName}"))
                startActivityForResult(invoke, settings, "updatePermission")
            } catch (_: Exception) { invoke.reject("permission") }
            return
        }
        downloadUpdate(invoke)
    }

    @ActivityCallback
    fun updatePermission(invoke: Invoke, result: ActivityResult) {
        if (host.packageManager.canRequestPackageInstalls()) downloadUpdate(invoke)
        else invoke.reject("permission")
    }

    private fun downloadUpdate(invoke: Invoke) {
        val tag = invoke.getArgs().optString("tag")
        updates.execute {
            try {
                val apk = checkNotNull(offered).also { check(it.tag == tag) }
                val file = Releases.download(host, apk)
                val uri = androidx.core.content.FileProvider.getUriForFile(
                    host, "${host.packageName}.fileprovider", file)
                host.runOnUiThread {
                    try {
                        check(!host.isFinishing && !host.isDestroyed && host.hasWindowFocus())
                        host.startActivity(Intent(Intent.ACTION_VIEW).apply {
                            setDataAndType(uri,"application/vnd.android.package-archive")
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        })
                        invoke.resolve(JSObject())
                    } catch (_: Exception) { invoke.reject("installer") }
                }
            } catch (_: Exception) { invoke.reject("download") }
        }
    }

    @Command
    fun openReleases(invoke: Invoke) {
        host.runOnUiThread {
            try {
                // Открываем только страницу проекта. Адрес из ответа API не используем.
                host.startActivity(Intent(Intent.ACTION_VIEW,android.net.Uri.parse(
                    "https://github.com/a1xp0p/pim-chat-apk/releases/latest")))
                invoke.resolve(JSObject())
            } catch (_: Exception) { invoke.reject("Не удалось открыть браузер") }
        }
    }
    private val vault = LoginVault(host)
    // Собственный ключ Keystore. Команда доступна из Rust и не входит
    // в перечень действий WebView, чтобы сессия не попадала в JavaScript.
    private val telegram = LoginVault(host, "telegram")
    @Command
    fun telegramVault(invoke: Invoke) {
        try {
            val args = invoke.getArgs()
            val result = JSObject()
            when (args.getString("mode")) {
                "read" -> result.put("config", telegram.read() ?: JSONObject())
                "write" -> {
                    val config = args.getJSONObject("config")
                    telegram.save(config)
                    TelegramService.sync(host,config)
                }
                "delete" -> {
                    TelegramService.sync(host,null)
                    telegram.forget()
                    LoginVault(host,"telegram_cursor").forget()
                }
                else -> error("mode")
            }
            invoke.resolve(result)
        } catch (_: Exception) {
            invoke.reject("Ошибка хранилища Telegram")
        }
    }
    // Нативный обмен по идентификатору системного выбора, без передачи пути в WebView.
    @Command
    fun telegramFile(invoke: Invoke) {
        worker.execute {
            try {
                val args = invoke.getArgs()
                if (args.has("id")) {
                    invoke.resolve(JSObject(files.upload(args.getString("id")).toString()))
                } else {
                    files.prepareSave(files.decode(args,args))
                    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "application/octet-stream"
                        putExtra(Intent.EXTRA_TITLE,args.getString("name"))
                    }
                    host.runOnUiThread { startActivityForResult(invoke,intent,"chatSaved") }
                }
            } catch (_: Exception) { invoke.reject("Ошибка файла Telegram. Лимит 8 МиБ.") }
        }
    }

    @Command
    fun telegramPermission(invoke: Invoke) {
        host.runOnUiThread {
            if (android.os.Build.VERSION.SDK_INT >= 33 &&
                host.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                requestPermissionForAlias("alerts",invoke,"telegramAllowed")
            else telegramAllowed(invoke)
        }
    }
    @PermissionCallback
    fun telegramAllowed(invoke: Invoke) {
        if (ChatAlerts(host).allowed()) invoke.resolve(JSObject())
        else invoke.reject("Разрешите уведомления PIM Chat в Android")
    }
    private val files = ChatFiles(host)
    private val audio = VoiceInput()
    private val active get() = ChatLink.active
    private val up get() = ChatLink.up
    private var pending: Config? = null

    // Запрашиваем разрешение один раз после загрузки истории. После отказа
    // повторный запрос возможен только по явной команде пользователя.
    @Command
    fun notifications(invoke: Invoke) = notificationOptions(invoke,false)

    @PermissionCallback
    fun callMicResult(invoke: Invoke) = notificationOptions(invoke,true)

    private fun notificationOptions(invoke: Invoke, micResult: Boolean) {
        host.runOnUiThread {
            try {
                val args = invoke.getArgs()
                val mode = args.getString("mode")
                val prefs = host.getSharedPreferences("alerts",0)
                val alerts = ChatAlerts(host)
                val power = host.getSystemService(android.os.PowerManager::class.java)
                val exempt = power.isIgnoringBatteryOptimizations(host.packageName)
                val settings = android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS
                when (mode) {
                    "disable", "logout" -> {
                        if (mode == "disable") prefs.edit().putBoolean("wanted",false).apply()
                        ChatService.stop(host,mode == "logout")
                    }
                    "enable", "start" -> {
                        if (mode == "enable") prefs.edit().putBoolean("wanted",true).apply()
                        if (prefs.getBoolean("wanted",true)) {
                            if (android.os.Build.VERSION.SDK_INT >= 33 &&
                                host.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                                !prefs.getBoolean("asked",false)) {
                                prefs.edit().putBoolean("asked",true).apply()
                                requestPermissionForAlias("alerts",invoke,"alertsAllowed")
                                return@runOnUiThread
                            }
                            if (alerts.allowed() || alerts.callsAllowed()) ChatService.start(host,args.getString("token"),args.getLong("cursor"))
                            else if (mode == "enable") notificationSettings(settings)
                        }
                    }
                    "sound" -> notificationSettings(settings)
                    "microphone" -> if (!micResult && host.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissionForAlias("mic",invoke,"callMicResult")
                        return@runOnUiThread
                    }
                    "calls" -> notificationSettings(settings,ChatAlerts.CALLS)
                    "fullscreen" -> if (android.os.Build.VERSION.SDK_INT >= 34) {
                        host.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                            android.net.Uri.parse("package:" + host.packageName)))
                    }
                    "battery" -> if (!exempt) {
                        try {
                            host.startActivity(Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                                android.net.Uri.parse("package:" + host.packageName)))
                        } catch (_: Exception) {
                            host.startActivity(Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                        }
                    }
                    "test" -> alerts.alert(true)
                }
                invoke.resolve(JSObject().apply {
                    put("enabled",ChatService.enabled)
                    put("microphone",host.checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)
                    put("allowed",alerts.allowed())
                    put("messageBanner",alerts.banners(ChatAlerts.MESSAGES))
                    put("callBanner",alerts.callsAllowed() && alerts.banners(ChatAlerts.CALLS))
                    put("fullScreen",alerts.fullScreen())
                    put("restore",ChatService.canRestore(host))
                    put("audible",alerts.audible())
                    put("battery",exempt)
                })
            } catch (_: Exception) { invoke.reject("Проверьте настройки уведомлений PIM Chat в Android") }
        }
    }

    private fun notificationSettings(appSettings: String, channel: String = ChatAlerts.MESSAGES) {
        val intent = Intent(appSettings).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,host.packageName)
        if (host.getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled()) {
            intent.action = android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS
            intent.putExtra(android.provider.Settings.EXTRA_CHANNEL_ID,channel)
        }
        host.startActivity(intent)
    }

    @PermissionCallback
    fun alertsAllowed(invoke: Invoke) = notifications(invoke)

    // В WebView возвращаются только открытые параметры подключения.
    private fun metadata(entry: JSONObject) = JSObject().apply {
        for (key in listOf("ip","port","user","internal")) put(key,entry.get(key))
        put("https",entry.optBoolean("https"))
        put("ca",entry.optString("ca",""))
        if (entry.optString("ca","").isNotEmpty()) put("fingerprint",java.security.MessageDigest.getInstance("SHA-256")
            .digest(android.util.Base64.decode(entry.getString("ca"),android.util.Base64.DEFAULT)).joinToString("") { "%02x".format(it) })
        put("direct",entry.optBoolean("direct"))
    }

    @Command
    fun restore(invoke: Invoke) {
        worker.execute {
            try {
                val saved = vault.read() ?: return@execute invoke.resolve(JSObject())
                if (!saved.getBoolean("internal")) return@execute invoke.resolve(metadata(saved))
                val config = Config.parse(saved.getString("config").byteInputStream())
                if (up && config == active) return@execute invoke.resolve(metadata(saved))
                pending = config
                authorize(invoke)
            } catch (_: Exception) { invoke.reject("Не удалось восстановить вход. Удалите сохранённые данные и войдите снова.") }
        }
    }

    @Command
    fun forget(invoke: Invoke) {
        worker.execute {
            try {
                ChatService.stop(host,true)
                vault.forget()
                files.discard("")
                ChatLink.disconnect()
                invoke.resolve(JSObject())
            } catch (_: Exception) { invoke.reject("Не удалось завершить выход. Повторите удаление данных.") }
        }
    }

    // Конфигурацию сохраняем только после успешного входа. Не передаём ключ в JS и журнал.
    @Command
    fun connect(invoke: Invoke) {
        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            type = "*/*"
            addCategory(Intent.CATEGORY_OPENABLE)
        }
        startActivityForResult(invoke, pick, "picked")
    }

    @Command
    fun scanServer(invoke: Invoke) = scanWireGuard(invoke)

    @Command
    fun scanWireGuard(invoke: Invoke) {
        try {
            val scan = ScanOptions().setCaptureActivity(WireGuardScanner::class.java)
                .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                .setPrompt(if (invoke.command == "scanServer") "Наведите камеру на QR-код PIM Server" else "Наведите камеру на QR-код WireGuard")
                .setBarcodeImageEnabled(false).setBeepEnabled(false)
                .createScanIntent(host)
            startActivityForResult(invoke, scan, "scanned")
        } catch (_: Exception) { invoke.reject("Не удалось открыть камеру") }
    }

    @ActivityCallback
    fun scanned(invoke: Invoke, result: ActivityResult) {
        val text = result.data?.getStringExtra("SCAN_RESULT")
        if (result.resultCode != Activity.RESULT_OK || text.isNullOrBlank()) {
            if (host.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED)
                invoke.reject("Для чтения QR-кода разрешите доступ к камере в настройках Android.")
            else invoke.resolve(JSObject().apply { put("cancelled",true) })
            return
        }
        if (invoke.command == "scanServer") {
            try {
                val obj = JSONObject(text)
                val ca = obj.optString("ca","")
                val hash = if (ca.isEmpty()) "Системные сертификаты" else java.security.MessageDigest.getInstance("SHA-256")
                    .digest(ChatLink.root(ca).encoded).joinToString("") { "%02x".format(it) }
                invoke.resolve(JSObject().apply {
                    put("ip",obj.getString("host"))
                    put("port",obj.getInt("port"))
                    put("ca",ca)
                    put("fingerprint",hash)
                })
            } catch (_:Exception) { invoke.reject("Проверьте QR-код сервера PIM и срок сертификата") }
            return
        }
        worker.execute { importTunnel(invoke,"QR-код WireGuard") { text } }
    }

    @ActivityCallback
    fun picked(invoke: Invoke, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null || uri.scheme != "content")
            return invoke.reject("Файл не выбран")
        worker.execute {
            importTunnel(invoke,"файл WireGuard .conf") {
                val input = host.contentResolver.openInputStream(uri) ?: error("file")
                val bytes = ByteArray(65537)
                var n = 0
                input.use {
                    while (n < bytes.size) {
                        val count = it.read(bytes, n, bytes.size - n)
                        if (count <= 0) break
                        n += count
                    }
                }
                require(n < bytes.size)
                String(bytes, 0, n, Charsets.UTF_8)
            }
        }
    }

    private fun importTunnel(invoke: Invoke, source: String, read: () -> String) {
        try {
            // Списки приложений из файла и QR игнорируем. VPN только для PIM.
            val config = read().removePrefix("\uFEFF").lineSequence().filterNot {
                it.substringBefore('=').trim().lowercase() in listOf("includedapplications", "excludedapplications")
            }.joinToString("\n") {
                if (it.substringBefore('#').trim().equals("[Interface]", true))
                    "[Interface]\nIncludedApplications = " + host.packageName else it
            }
            val profile = Config.parse(config.byteInputStream())
            require(profile.peers.isNotEmpty() && profile.getInterface().includedApplications == setOf(host.packageName))
            pending = profile
            authorize(invoke)
        } catch (_: Exception) {
            pending = null
            invoke.reject("Проверьте $source")
        }
    }

    private fun authorize(invoke: Invoke) {
        host.runOnUiThread {
            val permission = VpnService.prepare(host)
            if (permission == null) activate(invoke)
            else startActivityForResult(invoke, permission, "approved")
        }
    }

    @ActivityCallback
    fun approved(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode == Activity.RESULT_OK) activate(invoke)
        else {
            pending = null
            invoke.reject("Android не разрешил VPN")
        }
    }

    private fun activate(invoke: Invoke) {
        worker.execute {
            try {
                val profile = requireNotNull(pending)
                require(profile.getInterface().includedApplications == setOf(host.packageName))
                if (invoke.command != "restore") ChatService.stop(host,true)
                ChatLink.connect(host,profile)
                if (invoke.command == "restore") invoke.resolve(metadata(requireNotNull(vault.read())))
                else invoke.resolve(JSObject())
            } catch (_: Exception) {
                invoke.reject("Не удалось запустить WireGuard")
            } finally { pending = null }
        }
    }

    @Command
    fun disconnect(invoke: Invoke) {
        worker.execute {
            try {
                ChatService.stop(host,true)
                ChatLink.disconnect()
                invoke.resolve(JSObject())
            } catch (_: Exception) { invoke.reject("Отключите VPN в Android") }
        }
    }

    override fun onDestroy(activity: AppCompatActivity) {
        audio.stop(true)
        worker.execute { if (!ChatService.enabled) ChatLink.disconnect() }
        worker.shutdown()
        updates.shutdownNow()
    }

    override fun onStop(activity: AppCompatActivity) {
        audio.stop(true)
    }

    @Command
    fun startAudio(invoke: Invoke) {
        if (host.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
            micAllowed(invoke)
        else requestPermissionForAlias("mic",invoke,"micAllowed")
    }

    @PermissionCallback
    fun micAllowed(invoke: Invoke) {
        try {
            check(host.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
            audio.start()
            invoke.resolve(JSObject())
        } catch (_: Exception) { invoke.reject("Микрофон недоступен. Проверьте разрешение в Android.") }
    }

    @Command
    fun finishAudio(invoke: Invoke) {
        try {
            val pcm = audio.stop(false)
            require(pcm.isNotEmpty())
            invoke.resolve(JSObject().apply { put("pcm",Base64.encodeToString(pcm,Base64.NO_WRAP)) })
        } catch (_: Exception) { invoke.reject("Нет записи. Повторите диктовку.") }
    }

    @Command
    fun cancelAudio(invoke: Invoke) {
        audio.stop(true)
        invoke.resolve(JSObject())
    }

    @Command
    fun pickChat(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            val args = invoke.getArgs()
            type = when {
                args.optBoolean("video") -> "video/*"
                args.optBoolean("image") -> "image/*"
                else -> "*/*"
            }
            addCategory(Intent.CATEGORY_OPENABLE)
        }
        startActivityForResult(invoke,intent,"chatPicked")
    }

    @ActivityCallback
    fun chatPicked(invoke: Invoke, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return invoke.resolve(JSObject())
        worker.execute {
            try { invoke.resolve(files.pick(uri)) }
            catch (_: Exception) { invoke.reject("Не удалось выбрать файл. Лимит 8 МиБ.") }
        }
    }

    @Command
    fun discardChat(invoke: Invoke) {
        worker.execute {
            files.discard(invoke.getArgs().getString("id"))
            invoke.resolve(JSObject())
        }
    }

    @ActivityCallback
    fun chatSaved(invoke: Invoke, result: ActivityResult) {
        worker.execute {
            try {
                files.finishSave(if (result.resultCode == Activity.RESULT_OK) result.data?.data else null)
                invoke.resolve(JSObject())
            } catch (_: Exception) { invoke.reject("Файл не сохранён") }
        }
    }

    @Command
    fun saveChat(invoke: Invoke) = exchange(invoke,false)
    @Command
    fun showChat(invoke: Invoke) = exchange(invoke,false)
    @Command
    fun resumeLogin(invoke: Invoke) = exchange(invoke,false)

    @Command
    fun post(invoke: Invoke) = exchange(invoke, false)

    @Command
    fun probe(invoke: Invoke) = exchange(invoke, true)

    // У теста и чата один режим подключения. Проверяем сеть заново на каждом шаге,
    // потому что Android может сменить её между двумя вызовами.
    private fun exchange(invoke: Invoke, testing: Boolean) {
        // Передача вложения не задерживает управление медиасеансом.
        val isCall=invoke.command=="post" && invoke.getArgs().optString("body").startsWith("{\"op\":\"call\"")
        (if(isCall) signaling else worker).execute {
            try {
                // Автовход читает назначение и секрет из одной записи. Параметры
                // сервера из WebView при этом не используются.
                val saved = if (invoke.command == "resumeLogin") requireNotNull(vault.read()) else null
                val args = saved?.let { metadata(it) } ?: invoke.getArgs()
                if (saved != null && args.getBoolean("internal") &&
                    saved.getString("config") != active?.toWgQuickString())
                    return@execute invoke.reject("Профиль VPN изменился. Войдите вручную.")
                val stage = if (testing) args.getString("stage") else "post"
                if (testing) require(stage in setOf("vpn", "route", "tcp", "http"))
                val ip = args.getString("ip")
                val port = args.getInt("port")
                val direct = args.optBoolean("direct")
                val https = args.optBoolean("https")
                val ca = args.optString("ca","")
                val net = ChatLink.network(host,ip,port,args.getBoolean("internal"),direct,https,stage=="vpn")
                if (stage == "vpn" || stage == "route") return@execute invoke.resolve(JSObject())
                if (stage == "tcp") {
                    net.socketFactory.createSocket().use { it.connect(InetSocketAddress(net.getByName(ip), port), 6000) }
                    return@execute invoke.resolve(JSObject())
                }
                val download = invoke.command == "saveChat" || invoke.command == "showChat"
                val upload = args.has("pickedId") && !testing
                val conn = ChatLink.connection(net,ip,port,https,ca,download || upload)
                try {
                    // Сохраняем исходную строку JSON без повторного разбора полей
                    // Android. Длина запроса задаётся в байтах UTF-8.
                    // В 0.8.9 нет отдельного метода проверки. Неизвестная операция
                    // отклоняется до авторизации, записи в журнал и изменения данных.
                    val json = when {
                        testing -> """{"op":"pim_connection_test"}"""
                        saved != null -> JSONObject().put("op","login").put("user",saved.getString("user"))
                            .put("password",saved.getString("password")).toString()
                        upload -> {
                            val file = try { files.upload(args.getString("pickedId")) }
                                catch (_: Exception) { return@execute invoke.reject("Выберите файл заново. Лимит 8 МиБ.") }
                            JSONObject(args.getString("body")).put("op","sendfile").put("file",file).toString()
                        }
                        else -> args.getString("body")
                    }
                    val body = json.toByteArray(Charsets.UTF_8)
                    conn.setFixedLengthStreamingMode(body.size)
                    conn.outputStream.use { it.write(body) }
                    if (testing) {
                        val status = conn.responseCode
                        if (status !in 100..599) return@execute invoke.reject("Нет корректного ответа HTTP")
                        // Не передаём в интерфейс произвольные страницы и тексты ошибок.
                        val reply = if (status == 422) conn.errorStream?.bufferedReader()?.use { reader ->
                            val buf = CharArray(1024)
                            var n = 0
                            while (n < buf.size) {
                                val count = reader.read(buf, n, buf.size - n)
                                if (count <= 0) break
                                n += count
                            }
                            String(buf, 0, n)
                        }.orEmpty() else ""
                        val result = JSObject()
                        result.put("status", status)
                        result.put("pim", listOf("pim_connection_test", "login", "sync", "send", "group", "read")
                            .all { reply.contains(it) })
                        return@execute invoke.resolve(result)
                    }
                    when (conn.responseCode) {
                        200 -> {
                            val reply = JSObject(conn.inputStream.bufferedReader().use { it.readText() })
                            if (download) {
                                try {
                                    val bytes = files.decode(reply,args)
                                    if (invoke.command == "showChat") return@execute invoke.resolve(files.preview(bytes))
                                    files.prepareSave(bytes)
                                    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                                        addCategory(Intent.CATEGORY_OPENABLE)
                                        type = "application/octet-stream"
                                        putExtra(Intent.EXTRA_TITLE,reply.getString("name"))
                                    }
                                    host.runOnUiThread { startActivityForResult(invoke,intent,"chatSaved") }
                                } catch (_: Exception) { invoke.reject("Не удалось прочитать вложение") }
                                return@execute
                            }
                            if (reply.has("token") && JSONObject(json).getString("op") == "login") {
                                try {
                                    val entry = saved ?: JSONObject(json).put("ip",ip).put("port",port)
                                        .put("internal",args.getBoolean("internal"))
                                        .put("direct",direct).put("https",https).put("ca",ca)
                                    if (!entry.has("stream")) {
                                        val persist = saved != null || args.optBoolean("remember")
                                        entry.put("stream",java.util.UUID.randomUUID().toString()).put("persistent",persist)
                                        if (persist) {
                                            if (args.getBoolean("internal")) entry.put("config",requireNotNull(active).toWgQuickString())
                                            vault.save(entry)
                                        } else vault.forget()
                                    }
                                    ChatService.bind(host,entry,reply.getString("token"))
                                } catch (_: Exception) {
                                    return@execute invoke.reject("Не удалось обновить защищённое хранилище Android")
                                }
                            }
                            if (saved != null) reply.put("account",metadata(saved))
                            // У страницы старой истории свой курсор. Служба оповещений
                            // принимает только общий журнал, иначе потребует отсутствующий read.
                            if (JSONObject(json).optString("op") == "sync" && reply.has("messages") && reply.has("cursor"))
                                ChatService.received(host,JSONObject(json).getString("token"),reply,args.optString("openChat",""))
                            invoke.resolve(reply)
                        }
                        401 -> invoke.reject("PIM_HTTP_401")
                        403 -> invoke.reject("PIM_REVOKED")
                        409 -> invoke.reject("Участник занят или конференция заполнена")
                        503 -> invoke.reject("Недоступен медиасервер PIM")
                        429 -> invoke.reject("Слишком много попыток. Подождите минуту.")
                        422 -> invoke.reject("Проверьте версию сервера. Для вложений нужен pim-server 0.8.12")
                        404 -> invoke.reject("API /v1 не найден. Проверьте порт сервера сообщений")
                        400 -> invoke.reject("Проверьте получателя и текст сообщения")
                        else -> invoke.reject("Ошибка сервера HTTP " + conn.responseCode)
                    }
                } finally { conn.disconnect() }
            } catch (_: javax.net.ssl.SSLException) {
                invoke.reject("Ошибка TLS. Проверьте адрес, срок сертификата и доверенный центр PIM.")
            } catch (e: ChatLink.Unavailable) {
                invoke.reject(e.message ?: "Сеть недоступна")
            } catch (_: SocketTimeoutException) {
                invoke.reject("Истекло время ожидания. Проверьте сеть, доступность сервера и брандмауэр.")
            } catch (_: NoRouteToHostException) {
                invoke.reject("Узел недоступен. Проверьте маршрут к серверу и обратный маршрут.")
            } catch (_: ConnectException) {
                invoke.reject("Не удалось подключиться. Проверьте запуск pim-server, адрес прослушивания и порт.")
            } catch (_: Exception) { invoke.reject("Сервер недоступен. Проверьте сеть, адрес и порт") }
        }
    }
}
