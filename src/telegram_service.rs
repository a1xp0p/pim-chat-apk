//! Фоновая служба использует тот же клиент и блокировку, что и окно.
use jni::{
    objects::{JObject, JString},
    sys::jstring,
    JNIEnv,
};
use serde_json::{json, Value};

// Вызывается из отдельного потока Android даже при отсутствии WebView.
#[no_mangle]
pub extern "system" fn Java_ru_pim_chat_TelegramService_pollTelegram(
    mut env: JNIEnv,
    _service: JObject,
    config: JString,
) -> jstring {
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let raw: String = env.get_string(&config).ok()?.into();
        let mut cfg: Value = serde_json::from_str(&raw).ok()?;
        if cfg["background"] != true || !cfg["key"].is_string() {
            return None;
        }
        tauri::async_runtime::block_on(async {
            let _guard = pim_telegram::VAULT.try_lock().ok()?;
            let reply = pim_telegram::request("android", &json!({"op":"dialogs"}), &mut cfg)
                .await
                .ok()?;
            pim_telegram::notification_summary(&cfg, &reply)
        })
    }))
    .ok()
    .flatten();
    env.new_string(result.unwrap_or_default())
        .map(|s| s.into_raw())
        .unwrap_or_default()
}
