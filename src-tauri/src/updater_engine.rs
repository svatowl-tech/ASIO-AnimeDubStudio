use chrono::Utc;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::Emitter;
use tokio::io::AsyncWriteExt;
use url::Url;

const DEFAULT_GITHUB_REPO: &str = "svatowl-tech/ASIO-AnimeDubStudio";
const USER_AGENT: &str = "DubStudio-Pro-Updater/1.2";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseAssetInfo {
    pub name: String,
    pub download_url: String,
    pub size: u64,
    pub kind: String,
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub tag_name: String,
    pub name: String,
    pub release_notes: String,
    pub published_at: Option<String>,
    pub release_url: String,
    pub is_prerelease: bool,
    pub asset: Option<ReleaseAssetInfo>,
    pub all_assets: Vec<ReleaseAssetInfo>,
    pub repository: String,
    pub install_mode: String,
    pub checked_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub stage: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u8,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallResult {
    pub mode: String,
    pub message: String,
    pub file_path: String,
    pub will_restart: bool,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    published_at: Option<String>,
    html_url: String,
    prerelease: bool,
    draft: bool,
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
    size: u64,
    digest: Option<String>,
}

pub fn normalize_github_repo(input: &str) -> Result<String, String> {
    let mut s = input.trim().to_string();
    if s.is_empty() {
        return Ok(DEFAULT_GITHUB_REPO.to_string());
    }

    if let Some(rest) = s
        .strip_prefix("https://github.com/")
        .or_else(|| s.strip_prefix("http://github.com/"))
        .or_else(|| s.strip_prefix("github.com/"))
    {
        s = rest.to_string();
    }

    s = s.trim_matches('/').to_string();
    if let Some(stripped) = s.strip_suffix(".git") {
        s = stripped.to_string();
    }

    let parts: Vec<&str> = s.split('/').filter(|p| !p.is_empty()).collect();
    if parts.len() < 2 {
        return Err("Некорректный формат репозитория. Укажите owner/repo или ссылку на GitHub.".to_string());
    }

    let owner = parts[0];
    let repo = parts[1];
    let valid_part = |p: &str| {
        !p.is_empty()
            && p.len() <= 100
            && p.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    };

    if !valid_part(owner) || !valid_part(repo) {
        return Err("Имя владельца или репозитория содержит недопустимые символы.".to_string());
    }

    Ok(format!("{}/{}", owner, repo))
}

fn validate_trusted_github_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw).map_err(|_| "Некорректная ссылка на файл обновления.".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Разрешены только защищённые HTTPS-ссылки для обновлений.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Отсутствует домен в ссылке обновления.".to_string())?
        .to_lowercase();

    let allowed = host == "github.com"
        || host == "api.github.com"
        || host == "objects.githubusercontent.com"
        || host == "release-assets.githubusercontent.com"
        || host.ends_with(".githubusercontent.com");

    if !allowed {
        return Err(format!("Недоверенный источник загрузки: {}", host));
    }

    Ok(parsed)
}

#[derive(Debug, Clone, Eq, PartialEq)]
struct ParsedVersion {
    major: u64,
    minor: u64,
    patch: u64,
    pre: Vec<String>,
}

fn parse_version(raw: &str) -> Option<ParsedVersion> {
    let trimmed = raw.trim().trim_start_matches('v').trim_start_matches('V');
    let without_build = trimmed.split('+').next().unwrap_or(trimmed);
    let mut parts = without_build.splitn(2, '-');
    let core = parts.next()?.trim();
    let pre_raw = parts.next();

    let nums: Vec<&str> = core.split('.').collect();
    if nums.is_empty() || nums.len() > 4 {
        return None;
    }
    let major = nums.first()?.parse::<u64>().ok()?;
    let minor = nums.get(1).and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let patch = nums.get(2).and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);

    let pre = match pre_raw {
        Some(p) if !p.trim().is_empty() => p.split('.').map(|s| s.trim().to_string()).collect(),
        _ => Vec::new(),
    };

    Some(ParsedVersion {
        major,
        minor,
        patch,
        pre,
    })
}

fn compare_semver(current: &str, candidate: &str) -> Ordering {
    let (Some(a), Some(b)) = (parse_version(current), parse_version(candidate)) else {
        return candidate.trim().cmp(current.trim());
    };

    match a.major.cmp(&b.major) {
        Ordering::Equal => {}
        ord => return ord.reverse(), // return candidate vs current
    }
    match a.minor.cmp(&b.minor) {
        Ordering::Equal => {}
        ord => return ord.reverse(),
    }
    match a.patch.cmp(&b.patch) {
        Ordering::Equal => {}
        ord => return ord.reverse(),
    }

    // No prerelease > has prerelease
    match (a.pre.is_empty(), b.pre.is_empty()) {
        (true, true) => Ordering::Equal,
        (true, false) => Ordering::Less,    // candidate is older prerelease
        (false, true) => Ordering::Greater, // candidate is stable release
        (false, false) => {
            let max_len = a.pre.len().max(b.pre.len());
            for i in 0..max_len {
                match (a.pre.get(i), b.pre.get(i)) {
                    (None, Some(_)) => return Ordering::Greater,
                    (Some(_), None) => return Ordering::Less,
                    (Some(sa), Some(sb)) => match (sa.parse::<u64>(), sb.parse::<u64>()) {
                        (Ok(na), Ok(nb)) => {
                            if na != nb {
                                return nb.cmp(&na);
                            }
                        }
                        (Ok(_), Err(_)) => return Ordering::Greater,
                        (Err(_), Ok(_)) => return Ordering::Less,
                        (Err(_), Err(_)) => {
                            if sa != sb {
                                return sb.cmp(sa);
                            }
                        }
                    },
                    (None, None) => break,
                }
            }
            Ordering::Equal
        }
    }
}

fn detect_install_mode() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        if let Ok(exe_path) = std::env::current_exe() {
            let lower = exe_path.to_string_lossy().to_lowercase();
            if lower.contains("portable") {
                return "windows_portable";
            }
            if let Some(dir) = exe_path.parent() {
                let has_uninstaller = dir.join("uninstall.exe").exists()
                    || dir.join("Uninstall.exe").exists()
                    || dir.join("unins000.exe").exists();
                if has_uninstaller
                    || lower.contains("\\program files\\")
                    || lower.contains("\\program files (x86)\\")
                    || lower.contains("\\appdata\\local\\programs\\")
                {
                    return "windows_installer";
                }
            }
        }
        return "windows_portable";
    }

    #[cfg(target_os = "macos")]
    {
        return "macos_dmg";
    }

    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("APPIMAGE").is_some() {
            return "linux_appimage";
        }
        return "linux_deb";
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        return "unknown";
    }
}

fn classify_asset_kind(name: &str) -> String {
    let lower = name.to_lowercase();
    if lower.ends_with(".exe") && lower.contains("portable") {
        "windows_portable".to_string()
    } else if lower.ends_with(".exe") {
        "windows_nsis".to_string()
    } else if lower.ends_with(".msi") {
        "windows_msi".to_string()
    } else if lower.ends_with(".dmg") {
        "macos_dmg".to_string()
    } else if lower.ends_with(".appimage") {
        "linux_appimage".to_string()
    } else if lower.ends_with(".deb") {
        "linux_deb".to_string()
    } else if lower.ends_with(".zip") || lower.ends_with(".tar.gz") {
        "archive".to_string()
    } else {
        "other".to_string()
    }
}

fn pick_best_asset(assets: &[ReleaseAssetInfo], install_mode: &str) -> Option<ReleaseAssetInfo> {
    let priority: &[&str] = match install_mode {
        "windows_portable" => &["windows_portable", "windows_nsis", "windows_msi", "archive"],
        "windows_installer" => &["windows_nsis", "windows_msi", "windows_portable", "archive"],
        "macos_dmg" => &["macos_dmg", "archive"],
        "linux_appimage" => &["linux_appimage", "linux_deb", "archive"],
        "linux_deb" => &["linux_deb", "linux_appimage", "archive"],
        _ => &["windows_nsis", "macos_dmg", "linux_appimage", "linux_deb", "archive"],
    };

    for target_kind in priority {
        if let Some(found) = assets.iter().find(|a| a.kind == *target_kind) {
            return Some(found.clone());
        }
    }

    assets
        .iter()
        .find(|a| a.kind != "other" && !a.name.to_lowercase().ends_with(".sig"))
        .cloned()
}

fn build_http_client() -> Result<Client, String> {
    Client::builder()
        .user_agent(USER_AGENT)
        .timeout(std::time::Duration::from_secs(600))
        .connect_timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Не удалось инициализировать сетевой клиент: {}", e))
}

fn extract_digest_sha256(digest: &Option<String>) -> Option<String> {
    let raw = digest.as_ref()?.trim();
    let hex = raw.strip_prefix("sha256:").unwrap_or(raw).trim().to_lowercase();
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hex)
    } else {
        None
    }
}

async fn fetch_sha256_sums(client: &Client, assets: &[GitHubAsset]) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let sums_asset = assets.iter().find(|a| {
        let lower = a.name.to_lowercase();
        lower == "sha256sums.txt" || lower == "sha256sums"
    });
    let Some(asset) = sums_asset else {
        return map;
    };
    if validate_trusted_github_url(&asset.browser_download_url).is_err() {
        return map;
    }

    let Ok(resp) = client
        .get(&asset.browser_download_url)
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
    else {
        return map;
    };
    if !resp.status().is_success() {
        return map;
    }
    let Ok(text) = resp.text().await else {
        return map;
    };

    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let (Some(hash_raw), Some(file_raw)) = (parts.next(), parts.next()) else {
            continue;
        };
        let hash = hash_raw.trim().to_lowercase();
        if hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
            let clean_name = file_raw.trim_start_matches('*').trim_start_matches("./");
            let file_name = Path::new(clean_name)
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| clean_name.to_string());
            map.insert(file_name, hash);
        }
    }

    map
}

fn sanitize_file_name(raw: &str) -> Result<String, String> {
    let name = Path::new(raw)
        .file_name()
        .ok_or_else(|| "Некорректное имя файла обновления.".to_string())?
        .to_string_lossy()
        .to_string();

    if name.is_empty() || name == "." || name == ".." || name.contains('\0') {
        return Err("Недопустимое имя файла обновления.".to_string());
    }
    Ok(name)
}

fn emit_progress(app: &tauri::AppHandle, stage: &str, downloaded: u64, total: u64, message: &str) {
    let percent = if total > 0 {
        ((downloaded as f64 / total as f64) * 100.0).round().clamp(0.0, 100.0) as u8
    } else {
        0
    };
    let _ = app.emit(
        "update-progress",
        UpdateProgressEvent {
            stage: stage.to_string(),
            downloaded_bytes: downloaded,
            total_bytes: total,
            percent,
            message: message.to_string(),
        },
    );
}

#[tauri::command]
pub fn app_get_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub async fn app_check_github_update(
    app: tauri::AppHandle,
    repo: String,
    include_prerelease: bool,
) -> Result<UpdateCheckResult, String> {
    let normalized_repo = normalize_github_repo(&repo)?;
    let current_version = app.package_info().version.to_string();
    let client = build_http_client()?;

    let release = if include_prerelease {
        let url = format!("https://api.github.com/repos/{}/releases?per_page=10", normalized_repo);
        let resp = client
            .get(&url)
            .header("Accept", "application/vnd.github+json")
            .timeout(std::time::Duration::from_secs(20))
            .send()
            .await
            .map_err(|e| format!("Не удалось связаться с GitHub: {}", e))?;

        if resp.status().as_u16() == 404 {
            return Err(format!("Репозиторий или релизы не найдены ({}).", normalized_repo));
        }
        if resp.status().as_u16() == 403 {
            return Err("Превышен лимит запросов GitHub API. Попробуйте позже.".to_string());
        }
        if !resp.status().is_success() {
            return Err(format!("Ошибка GitHub API: HTTP {}", resp.status().as_u16()));
        }

        let releases: Vec<GitHubRelease> = resp
            .json()
            .await
            .map_err(|e| format!("Ошибка разбора ответа GitHub: {}", e))?;

        releases
            .into_iter()
            .find(|r| !r.draft)
            .ok_or_else(|| "В репозитории пока нет опубликованных релизов.".to_string())?
    } else {
        let url = format!("https://api.github.com/repos/{}/releases/latest", normalized_repo);
        let resp = client
            .get(&url)
            .header("Accept", "application/vnd.github+json")
            .timeout(std::time::Duration::from_secs(20))
            .send()
            .await
            .map_err(|e| format!("Не удалось связаться с GitHub: {}", e))?;

        if resp.status().as_u16() == 404 {
            return Err(format!("В репозитории {} пока нет релизов.", normalized_repo));
        }
        if resp.status().as_u16() == 403 {
            return Err("Превышен лимит запросов GitHub API. Попробуйте позже.".to_string());
        }
        if !resp.status().is_success() {
            return Err(format!("Ошибка GitHub API: HTTP {}", resp.status().as_u16()));
        }

        resp.json::<GitHubRelease>()
            .await
            .map_err(|e| format!("Ошибка разбора ответа GitHub: {}", e))?
    };

    let sha_map = fetch_sha256_sums(&client, &release.assets).await;
    let install_mode = detect_install_mode().to_string();

    let all_assets: Vec<ReleaseAssetInfo> = release
        .assets
        .iter()
        .filter(|a| {
            let lower = a.name.to_lowercase();
            !lower.ends_with(".sig")
                && lower != "sha256sums.txt"
                && lower != "sha256sums"
                && lower != "latest.json"
        })
        .map(|a| {
            let sha256 = sha_map
                .get(&a.name)
                .cloned()
                .or_else(|| extract_digest_sha256(&a.digest));
            ReleaseAssetInfo {
                name: a.name.clone(),
                download_url: a.browser_download_url.clone(),
                size: a.size,
                kind: classify_asset_kind(&a.name),
                sha256,
            }
        })
        .collect();

    let best_asset = pick_best_asset(&all_assets, &install_mode);
    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches('v')
        .trim_start_matches('V')
        .to_string();
    let has_update = compare_semver(&current_version, &latest_version) == Ordering::Greater;

    Ok(UpdateCheckResult {
        current_version,
        latest_version,
        has_update,
        tag_name: release.tag_name,
        name: release.name.unwrap_or_default(),
        release_notes: release.body.unwrap_or_default(),
        published_at: release.published_at,
        release_url: release.html_url,
        is_prerelease: release.prerelease,
        asset: best_asset,
        all_assets,
        repository: normalized_repo,
        install_mode,
        checked_at: Utc::now().to_rfc3339(),
    })
}

fn prepare_updates_dir() -> Result<PathBuf, String> {
    let dir = std::env::temp_dir().join("dubstudio-updates");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Не удалось создать временную папку обновлений: {}", e))?;
    Ok(dir)
}

#[cfg(target_os = "windows")]
fn install_windows_portable(downloaded_path: &Path) -> Result<UpdateInstallResult, String> {
    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Не удалось определить путь текущего приложения: {}", e))?;
    let updates_dir = prepare_updates_dir()?;
    let script_path = updates_dir.join("apply_update.ps1");
    let pid = std::process::id();

    let escape_ps = |p: &Path| p.to_string_lossy().replace('\'', "''");
    let script_content = format!(
        r#"$ErrorActionPreference = 'SilentlyContinue'
$targetPid = {pid}
$source = '{source}'
$target = '{target}'
$backup = "$target.bak"

for ($i = 0; $i -lt 60; $i++) {{
  if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) {{ break }}
  Start-Sleep -Milliseconds 300
}}

Start-Sleep -Milliseconds 400
if (Test-Path -LiteralPath $backup) {{
  Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
}}

if (Test-Path -LiteralPath $target) {{
  Move-Item -LiteralPath $target -Destination $backup -Force -ErrorAction SilentlyContinue
}}

try {{
  Copy-Item -LiteralPath $source -Destination $target -Force -ErrorAction Stop
  Remove-Item -LiteralPath $source -Force -ErrorAction SilentlyContinue
  Start-Process -FilePath $target
}} catch {{
  if (Test-Path -LiteralPath $backup) {{
    Move-Item -LiteralPath $backup -Destination $target -Force -ErrorAction SilentlyContinue
  }}
}}
"#,
        pid = pid,
        source = escape_ps(downloaded_path),
        target = escape_ps(&current_exe),
    );

    std::fs::write(&script_path, script_content)
        .map_err(|e| format!("Не удалось подготовить скрипт обновления: {}", e))?;

    std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-WindowStyle",
            "Hidden",
            "-File",
        ])
        .arg(&script_path)
        .spawn()
        .map_err(|e| format!("Не удалось запустить установщик обновления: {}", e))?;

    Ok(UpdateInstallResult {
        mode: "windows_portable".to_string(),
        message: "Обновление загружено. Приложение сейчас перезапустится.".to_string(),
        file_path: downloaded_path.to_string_lossy().to_string(),
        will_restart: true,
    })
}

#[cfg(target_os = "windows")]
fn install_windows_installer(downloaded_path: &Path, kind: &str) -> Result<UpdateInstallResult, String> {
    if kind == "windows_msi" {
        std::process::Command::new("msiexec")
            .arg("/i")
            .arg(downloaded_path)
            .spawn()
            .map_err(|e| format!("Не удалось запустить MSI-установщик: {}", e))?;
    } else {
        std::process::Command::new(downloaded_path)
            .spawn()
            .map_err(|e| format!("Не удалось запустить установщик: {}", e))?;
    }

    Ok(UpdateInstallResult {
        mode: "windows_installer".to_string(),
        message: "Установщик запущен. Приложение закроется для завершения обновления.".to_string(),
        file_path: downloaded_path.to_string_lossy().to_string(),
        will_restart: true,
    })
}

#[cfg(target_os = "linux")]
fn install_linux_appimage(downloaded_path: &Path) -> Result<UpdateInstallResult, String> {
    use std::os::unix::fs::PermissionsExt;
    let appimage_env = std::env::var_os("APPIMAGE")
        .ok_or_else(|| "Путь APPIMAGE не найден. Откройте скачанный файл вручную.".to_string())?;
    let target = PathBuf::from(appimage_env);

    let mut perms = std::fs::metadata(downloaded_path)
        .map_err(|e| format!("Не удалось прочитать метаданные файла: {}", e))?
        .permissions();
    perms.set_mode(0o755);
    std::fs::set_permissions(downloaded_path, perms)
        .map_err(|e| format!("Не удалось выдать права на запуск: {}", e))?;

    let backup = target.with_extension("AppImage.bak");
    let _ = std::fs::copy(&target, &backup);

    if let Err(err) = std::fs::rename(downloaded_path, &target) {
        std::fs::copy(downloaded_path, &target)
            .map_err(|e| format!("Не удалось заменить AppImage ({}; {}): проверьте права доступа.", err, e))?;
        let _ = std::fs::remove_file(downloaded_path);
    }

    std::process::Command::new(&target)
        .spawn()
        .map_err(|e| format!("Не удалось перезапустить обновлённый AppImage: {}", e))?;

    Ok(UpdateInstallResult {
        mode: "linux_appimage".to_string(),
        message: "AppImage обновлён. Запускается новая версия.".to_string(),
        file_path: target.to_string_lossy().to_string(),
        will_restart: true,
    })
}

fn open_file_with_system(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(path)
            .spawn()
            .map_err(|e| format!("Не удалось открыть файл: {}", e))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("Не удалось открыть образ DMG: {}", e))?;
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("Не удалось открыть пакет: {}", e))?;
        return Ok(());
    }
    #[allow(unreachable_code)]
    Err("Открытие файла не поддерживается на данной платформе.".to_string())
}

#[tauri::command]
pub async fn app_download_and_install_update(
    app: tauri::AppHandle,
    download_url: String,
    file_name: String,
    expected_sha256: Option<String>,
    asset_kind: String,
    auto_restart: bool,
) -> Result<UpdateInstallResult, String> {
    let valid_url = validate_trusted_github_url(&download_url)?;
    let safe_name = sanitize_file_name(&file_name)?;
    let updates_dir = prepare_updates_dir()?;
    let target_file = updates_dir.join(&safe_name);

    emit_progress(&app, "downloading", 0, 0, "Подключение к GitHub...");

    let client = build_http_client()?;
    let mut response = client
        .get(valid_url)
        .send()
        .await
        .map_err(|e| format!("Ошибка скачивания обновления: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("Не удалось скачать файл (HTTP {}).", response.status().as_u16()));
    }

    let total_bytes = response.content_length().unwrap_or(0);
    let mut file = tokio::fs::File::create(&target_file)
        .await
        .map_err(|e| format!("Не удалось создать временный файл: {}", e))?;

    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_emit = std::time::Instant::now();

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Соединение прервано во время загрузки: {}", e))?
    {
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Ошибка записи файла обновления: {}", e))?;
        hasher.update(&chunk);
        downloaded += chunk.len() as u64;

        if last_emit.elapsed().as_millis() >= 120 || (total_bytes > 0 && downloaded >= total_bytes) {
            emit_progress(&app, "downloading", downloaded, total_bytes, "Скачивание обновления...");
            last_emit = std::time::Instant::now();
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Ошибка завершения записи файла: {}", e))?;
    drop(file);

    emit_progress(&app, "verifying", downloaded, total_bytes, "Проверка целостности файла...");

    let actual_hash = format!("{:x}", hasher.finalize());
    if let Some(expected) = expected_sha256 {
        let normalized_expected = expected.trim().to_lowercase();
        if !normalized_expected.is_empty() && actual_hash != normalized_expected {
            let _ = std::fs::remove_file(&target_file);
            return Err("Контрольная сумма SHA-256 не совпала. Загрузка отменена в целях безопасности.".to_string());
        }
    }

    emit_progress(&app, "installing", downloaded, downloaded, "Подготовка установки...");

    #[cfg(target_os = "windows")]
    let install_result = {
        let mode = detect_install_mode();
        if asset_kind == "windows_portable" || (mode == "windows_portable" && asset_kind != "windows_nsis" && asset_kind != "windows_msi") {
            install_windows_portable(&target_file)?
        } else if asset_kind == "windows_nsis" || asset_kind == "windows_msi" {
            install_windows_installer(&target_file, &asset_kind)?
        } else {
            open_file_with_system(&target_file)?;
            UpdateInstallResult {
                mode: "opened_file".to_string(),
                message: "Файл обновления загружен и открыт.".to_string(),
                file_path: target_file.to_string_lossy().to_string(),
                will_restart: false,
            }
        }
    };

    #[cfg(target_os = "linux")]
    let install_result = {
        if asset_kind == "linux_appimage" && std::env::var_os("APPIMAGE").is_some() {
            install_linux_appimage(&target_file)?
        } else {
            open_file_with_system(&target_file)?;
            UpdateInstallResult {
                mode: "opened_installer".to_string(),
                message: "Пакет загружен и открыт. Завершите установку в системном окне.".to_string(),
                file_path: target_file.to_string_lossy().to_string(),
                will_restart: false,
            }
        }
    };

    #[cfg(target_os = "macos")]
    let install_result = {
        open_file_with_system(&target_file)?;
        UpdateInstallResult {
            mode: "opened_installer".to_string(),
            message: "Образ обновления открыт. Перенесите DubStudio Pro в папку «Программы».".to_string(),
            file_path: target_file.to_string_lossy().to_string(),
            will_restart: false,
        }
    };

    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    let install_result = {
        let _ = asset_kind;
        UpdateInstallResult {
            mode: "downloaded".to_string(),
            message: "Файл обновления загружен.".to_string(),
            file_path: target_file.to_string_lossy().to_string(),
            will_restart: false,
        }
    };

    if install_result.will_restart && auto_restart {
        emit_progress(&app, "ready_to_restart", downloaded, downloaded, &install_result.message);
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(600)).await;
            app_clone.exit(0);
        });
    }

    Ok(install_result)
}

#[tauri::command]
pub fn app_open_external_url(url: String) -> Result<(), String> {
    let parsed = Url::parse(url.trim()).map_err(|_| "Некорректная ссылка.".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Открытие разрешено только для защищённых HTTPS-ссылок.".to_string());
    }
    let clean = parsed.to_string();

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &clean])
            .spawn()
            .map_err(|e| format!("Не удалось открыть браузер: {}", e))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&clean)
            .spawn()
            .map_err(|e| format!("Не удалось открыть браузер: {}", e))?;
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&clean)
            .spawn()
            .map_err(|e| format!("Не удалось открыть браузер: {}", e))?;
        return Ok(());
    }
    #[allow(unreachable_code)]
    Err("Открытие ссылок не поддерживается на этой платформе.".to_string())
}

#[tauri::command]
pub fn app_relaunch(app: tauri::AppHandle) {
    app.restart();
}
