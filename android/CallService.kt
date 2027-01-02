package ru.pim.chat

import android.app.Service
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.PowerManager
import android.os.Build

// Запускаем только из видимого окна после разрешения микрофона и явного ответа.
// Сам звук остаётся в WebRTC. Служба удерживает аудиофокус и процессор во время звонка.
class CallService : Service() {
    companion object { @Volatile var active=false
        private set }
    private lateinit var wake: PowerManager.WakeLock
    private lateinit var audio: AudioManager
    private lateinit var focus: AudioFocusRequest
    private var oldMode=AudioManager.MODE_NORMAL
    override fun onBind(intent:Intent?)=null
    override fun onCreate(){
        super.onCreate()
        startForeground(107,ChatAlerts(this).status("Идёт звонок · вернуться в PIM",IncomingActivity.inCall))
        wake=getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"PIM:Call")
        wake.acquire()
        active=true
        audio=getSystemService(AudioManager::class.java)
        oldMode=audio.mode
        focus=AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()).build()
        audio.requestAudioFocus(focus)
        audio.mode=AudioManager.MODE_IN_COMMUNICATION
        // Если гарнитура подключена, предпочитаем её встроенному динамику.
        if(Build.VERSION.SDK_INT>=31) runCatching {
            audio.availableCommunicationDevices.firstOrNull {
                it.type==android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                it.type==android.media.AudioDeviceInfo.TYPE_BLE_HEADSET
            }?.let {audio.setCommunicationDevice(it)}
        }
    }
    override fun onStartCommand(intent:Intent?, flags:Int, id:Int)=START_NOT_STICKY
    override fun onDestroy(){
        if(Build.VERSION.SDK_INT>=31) runCatching { audio.clearCommunicationDevice() }
        active=false
        audio.mode=oldMode
        audio.abandonAudioFocusRequest(focus)
        if(wake.isHeld)wake.release()
        super.onDestroy()
    }
}
