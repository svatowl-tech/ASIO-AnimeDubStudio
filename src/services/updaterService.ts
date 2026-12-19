import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import {
  ReleaseAssetInfo,
  UpdateCheckResult,
  UpdateInstallResult,
  UpdateProgressEvent,
} from '../types/updater';

export const DEFAULT_GITHUB_REPO =
  typeof __DEFAULT_GITHUB_REPO__ !== 'undefined' && __DEFAULT_GITHUB_REPO__
    ? __DEFAULT_GITHUB_REPO__
    : 'svatowl-tech/ASIO-AnimeDubStudio';

export const FALLBACK_APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '1.2.0';

export const isTauriDesktop = (): boolean =>
  typeof window !== 'undefined' && !!(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;

export function normalizeGitHubRepo(raw: string): { valid: boolean; repo: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, repo: DEFAULT_GITHUB_REPO };
  }

  let cleaned = trimmed
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '');

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) {
    return {
      valid: false,
      repo: trimmed,
      error: 'Укажите формат owner/repo или ссылку на GitHub.',
    };
  }

  const [owner, repo] = parts;
  const partRe = /^[a-zA-Z0-9._-]{1,100}$/;
  if (!partRe.test(owner) || !partRe.test(repo)) {
    return {
      valid: false,
      repo: trimmed,
      error: 'Имя владельца или репозитория содержит недопустимые символы.',
    };
  }

  return { valid: true, repo: `${owner}/${repo}` };
}

export function compareSemver(current: string, candidate: string): number {
  const parse = (v: string) => {
    const clean = v.trim().replace(/^[vV]/, '').split('+')[0];
    const [core, preRaw] = clean.split('-', 2);
    const nums = core.split('.').map(n => parseInt(n, 10));
    return {
      major: Number.isFinite(nums[0]) ? nums[0] : 0,
      minor: Number.isFinite(nums[1]) ? nums[1] : 0,
      patch: Number.isFinite(nums[2]) ? nums[2] : 0,
      pre: preRaw ? preRaw.split('.').filter(Boolean) : [],
    };
  };

  const a = parse(current);
  const b = parse(candidate);

  if (a.major !== b.major) return b.major > a.major ? 1 : -1;
  if (a.minor !== b.minor) return b.minor > a.minor ? 1 : -1;
  if (a.patch !== b.patch) return b.patch > a.patch ? 1 : -1;

  if (a.pre.length === 0 && b.pre.length === 0) return 0;
  if (a.pre.length === 0) return -1;
  if (b.pre.length === 0) return 1;

  const maxLen = Math.max(a.pre.length, b.pre.length);
  for (let i = 0; i < maxLen; i++) {
    const pa = a.pre[i];
    const pb = b.pre[i];
    if (pa === undefined) return 1;
    if (pb === undefined) return -1;
    const na = /^\d+$/.test(pa) ? parseInt(pa, 10) : NaN;
    const nb = /^\d+$/.test(pb) ? parseInt(pb, 10) : NaN;
    if (Number.isFinite(na) && Number.isFinite(nb)) {
      if (na !== nb) return nb > na ? 1 : -1;
    } else if (pa !== pb) {
      return pb > pa ? 1 : -1;
    }
  }
  return 0;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  return `${value >= 100 || exp === 0 ? Math.round(value) : value.toFixed(1)} ${units[exp]}`;
}

export function formatAssetKindLabel(kind: string): string {
  switch (kind) {
    case 'windows_portable':
      return 'Windows Portable (.exe)';
    case 'windows_nsis':
      return 'Установщик Windows (.exe)';
    case 'windows_msi':
      return 'Пакет Windows (.msi)';
    case 'macos_dmg':
      return 'Образ macOS (.dmg)';
    case 'linux_appimage':
      return 'Linux AppImage';
    case 'linux_deb':
      return 'Пакет Linux (.deb)';
    case 'archive':
      return 'Архив';
    default:
      return 'Файл релиза';
  }
}

export async function getCurrentAppVersion(): Promise<string> {
  if (isTauriDesktop()) {
    try {
      const ver = await invoke<string>('app_get_version');
      if (ver) return ver;
    } catch {
      // Fall back to Vite build version
    }
  }
  return FALLBACK_APP_VERSION;
}

function classifyAssetWeb(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.exe') && lower.includes('portable')) return 'windows_portable';
  if (lower.endsWith('.exe')) return 'windows_nsis';
  if (lower.endsWith('.msi')) return 'windows_msi';
  if (lower.endsWith('.dmg')) return 'macos_dmg';
  if (lower.endsWith('.appimage')) return 'linux_appimage';
  if (lower.endsWith('.deb')) return 'linux_deb';
  if (lower.endsWith('.zip') || lower.endsWith('.tar.gz')) return 'archive';
  return 'other';
}

function pickBestAssetForBrowser(assets: ReleaseAssetInfo[]): ReleaseAssetInfo | null {
  if (assets.length === 0) return null;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  const priority = ua.includes('mac')
    ? ['macos_dmg', 'archive']
    : ua.includes('linux')
      ? ['linux_appimage', 'linux_deb', 'archive']
      : ['windows_nsis', 'windows_portable', 'windows_msi', 'archive'];

  for (const kind of priority) {
    const match = assets.find(a => a.kind === kind);
    if (match) return match;
  }
  return assets.find(a => a.kind !== 'other') || assets[0];
}

export async function checkForGitHubUpdate(
  repoInput: string,
  includePrerelease: boolean
): Promise<UpdateCheckResult> {
  const norm = normalizeGitHubRepo(repoInput);
  if (!norm.valid) {
    throw new Error(norm.error || 'Некорректный адрес репозитория.');
  }

  if (isTauriDesktop()) {
    return await invoke<UpdateCheckResult>('app_check_github_update', {
      repo: norm.repo,
      includePrerelease,
    });
  }

  // Web preview / browser fallback using GitHub Releases REST API
  const currentVersion = await getCurrentAppVersion();
  const endpoint = includePrerelease
    ? `https://api.github.com/repos/${norm.repo}/releases?per_page=10`
    : `https://api.github.com/repos/${norm.repo}/releases/latest`;

  const response = await fetch(endpoint, {
    headers: { Accept: 'application/vnd.github+json' },
  });

  if (response.status === 404) {
    throw new Error(`В репозитории ${norm.repo} пока нет опубликованных релизов.`);
  }
  if (response.status === 403) {
    throw new Error('Превышен лимит запросов GitHub API. Попробуйте чуть позже.');
  }
  if (!response.ok) {
    throw new Error(`Ошибка GitHub API: HTTP ${response.status}`);
  }

  const raw = await response.json();
  const release = Array.isArray(raw)
    ? raw.find((r: any) => !r.draft)
    : raw;

  if (!release || !release.tag_name) {
    throw new Error('Не найдено опубликованных релизов.');
  }

  const allAssets: ReleaseAssetInfo[] = (Array.isArray(release.assets) ? release.assets : [])
    .filter((a: any) => {
      const lower = String(a?.name || '').toLowerCase();
      return lower && !lower.endsWith('.sig') && lower !== 'sha256sums.txt' && lower !== 'sha256sums' && lower !== 'latest.json';
    })
    .map((a: any) => ({
      name: String(a.name),
      downloadUrl: String(a.browser_download_url),
      size: Number(a.size || 0),
      kind: classifyAssetWeb(String(a.name)),
      sha256: typeof a.digest === 'string' && a.digest.startsWith('sha256:') ? a.digest.slice(7) : null,
    }));

  const latestVersion = String(release.tag_name).trim().replace(/^[vV]/, '');
  const hasUpdate = compareSemver(currentVersion, latestVersion) > 0;

  return {
    currentVersion,
    latestVersion,
    hasUpdate,
    tagName: String(release.tag_name),
    name: String(release.name || release.tag_name),
    releaseNotes: String(release.body || ''),
    publishedAt: release.published_at || null,
    releaseUrl: String(release.html_url || `https://github.com/${norm.repo}/releases`),
    isPrerelease: !!release.prerelease,
    asset: pickBestAssetForBrowser(allAssets),
    allAssets,
    repository: norm.repo,
    installMode: 'web',
    checkedAt: new Date().toISOString(),
  };
}

export async function downloadAndInstallUpdate(
  asset: ReleaseAssetInfo,
  autoRestart: boolean = true
): Promise<UpdateInstallResult> {
  if (!isTauriDesktop()) {
    await openExternalUrl(asset.downloadUrl);
    return {
      mode: 'web_download',
      message: 'Загрузка файла открыта в браузере.',
      filePath: '',
      willRestart: false,
    };
  }

  return await invoke<UpdateInstallResult>('app_download_and_install_update', {
    downloadUrl: asset.downloadUrl,
    fileName: asset.name,
    expectedSha256: asset.sha256 || null,
    assetKind: asset.kind,
    autoRestart,
  });
}

export async function subscribeUpdateProgress(
  handler: (event: UpdateProgressEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriDesktop()) {
    return () => {};
  }
  return await listen<UpdateProgressEvent>('update-progress', e => {
    handler(e.payload);
  });
}

export async function openExternalUrl(url: string): Promise<void> {
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) {
    throw new Error('Разрешены только защищённые HTTPS-ссылки.');
  }

  if (isTauriDesktop()) {
    await invoke('app_open_external_url', { url: trimmed });
    return;
  }

  const anchor = document.createElement('a');
  anchor.href = trimmed;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.click();
}

export async function relaunchApp(): Promise<void> {
  if (isTauriDesktop()) {
    await invoke('app_relaunch');
  } else {
    window.location.reload();
  }
}
