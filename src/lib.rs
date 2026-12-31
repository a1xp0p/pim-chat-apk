// Обработка записи и модели входят в проект Android.
#[cfg(target_os = "android")]
mod telegram_service;
mod voice;

#[tauri::command]
fn version() -> String {
    format!(
        "PIM Chat {} · {}",
        env!("CARGO_PKG_VERSION"),
        env!("PIM_DATE")
    )
}

// Только локальное окно вызывает Android-плагин. Ключи VPN в WebView не передаются.
#[cfg(target_os = "android")]
#[tauri::command]
async fn request(
    plugin: tauri::State<'_, tauri::plugin::PluginHandle<tauri::Wry>>,
    action: String,
    data: serde_json::Value,
) -> Result<serde_json::Value, String> {
    if action == "telegram" {
        use serde_json::{json, Value};
        // Проверка маршрута не блокирует фоновый опрос и хранилище.
        if matches!(
            data["op"].as_str(),
            Some("routeStatus" | "routeList" | "routeTest")
        ) {
            return pim_telegram::diagnose("android", &data).await;
        }
        let _guard = pim_telegram::VAULT.lock().await;
        let err = "Ошибка хранилища Telegram";
        let stored: Value = plugin
            .run_mobile_plugin_async("telegramVault", json!({"mode":"read"}))
            .await
            .map_err(|_| err)?;
        let mut cfg = stored["config"].clone();
        let op = data["op"].as_str().unwrap_or("");
        if op == "settings" {
            return Ok(
                json!({"configured":cfg["api"].is_number(),"proxy":cfg["proxy"]!=false,"receive":cfg["receive"],"owner":cfg["owner"],"workers":cfg["workers"],"gateways":cfg["gateways"],"tcp":cfg["tcp"],"warm":cfg["warm"],"h2":cfg["h2"]!=false,"background":cfg["background"]}),
            );
        }
        // Пустой список запрещает получение. Смена фильтра не завершает сеанс.
        if matches!(op, "poll" | "download" | "read" | "send")
            && !cfg["receive"]
                .as_array()
                .is_some_and(|ids| ids.contains(&data["peer"]))
        {
            return Err("Чат отключён".into());
        }
        let reply = if op == "background" {
            if data["enabled"] == true {
                let _: Value = plugin
                    .run_mobile_plugin_async("telegramPermission", json!({}))
                    .await
                    .map_err(|e| e.to_string())?;
            }
            cfg["background"] = json!(data["enabled"] == true);
            json!({})
        } else if op == "filter" {
            let ids = data["receive"]
                .as_array()
                .filter(|v| {
                    v.iter()
                        .all(|n| n.as_str().is_some_and(|s| s.parse::<i64>().is_ok()))
                })
                .ok_or("Недопустимый список чатов")?;
            cfg["receive"] = json!(ids);
            json!({})
        } else {
            let mut r = data.clone();
            r["mobile"] = json!(true);
            if op == "send" {
                r["parts"] = json!([]);
                if let Some(id) = data["file"].as_str() {
                    let part: Value = plugin
                        .run_mobile_plugin_async("telegramFile", json!({"id":id}))
                        .await
                        .map_err(|e| e.to_string())?;
                    r["parts"] = json!([part]);
                }
            }
            pim_telegram::request("android", &r, &mut cfg).await?
        };
        if op == "download" && reply["bytes"].is_string() {
            // Системный диалог сохранения может оставаться открытым долго.
            drop(_guard);
            return plugin
                .run_mobile_plugin_async("telegramFile", reply)
                .await
                .map_err(|e| e.to_string());
        }
        if matches!(op, "check" | "auth" | "forget" | "filter" | "background") {
            let _: Value = plugin
                .run_mobile_plugin_async(
                    "telegramVault",
                    json!({"mode":if op=="forget"{"delete"}else{"write"},"config":cfg}),
                )
                .await
                .map_err(|_| err)?;
        }
        return Ok(reply);
    }
    if action == "transcribe" {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let recording: serde_json::Value = plugin
            .run_mobile_plugin_async("finishAudio", data)
            .await
            .map_err(|e| e.to_string())?;
        let pcm = STANDARD
            .decode(recording["pcm"].as_str().unwrap_or_default())
            .map_err(|_| "Ошибка чтения аудио".to_string())?;
        // Аудио не передаём в WebView и не отправляем на сервер.
        return tauri::async_runtime::spawn_blocking(move || voice::recognize(&pcm))
            .await
            .map_err(|_| "Ошибка tinyASR".to_string())?
            .map(serde_json::Value::String);
    }
    if !matches!(
        action.as_str(),
        "connect"
            | "scanServer"
            | "scanWireGuard"
            | "disconnect"
            | "callService"
            | "post"
            | "probe"
            | "notifications"
            | "latestRelease"
            | "installUpdate"
            | "openReleases"
            | "restore"
            | "resumeLogin"
            | "forget"
            | "startAudio"
            | "cancelAudio"
            | "pickChat"
            | "saveChat"
            | "showChat"
            | "discardChat"
    ) {
        return Err("Неизвестная команда".into());
    }
    plugin
        .run_mobile_plugin_async(&action, data)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "android")]
#[tauri::mobile_entry_point]
pub fn run() {
    use tauri::Manager;
    tauri::Builder::default()
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("pim")
                .setup(|app, api| {
                    app.manage(api.register_android_plugin("ru.pim.chat", "PimPlugin")?);
                    Ok(())
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![version, request])
        .run(tauri::generate_context!())
        .expect("Ошибка запуска PIM");
}
