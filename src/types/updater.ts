export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'ready_to_restart'
  | 'error';

export type InstallMode =
  | 'windows_portable'
  | 'windows_installer'
  | 'linux_appimage'
  | 'linux_deb'
  | 'macos_dmg'
  | 'web'
  | 'unknown';

export interface ReleaseAssetInfo {
  name: string;
  downloadUrl: string;
  size: number;
  kind: string;
  sha256?: string | null;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  tagName: string;
  name: string;
  releaseNotes: string;
  publishedAt?: string | null;
  releaseUrl: string;
  isPrerelease: boolean;
  asset?: ReleaseAssetInfo | null;
  allAssets: ReleaseAssetInfo[];
  repository: string;
  installMode: InstallMode | string;
  checkedAt: string;
}

export interface UpdateProgressEvent {
  stage: 'downloading' | 'verifying' | 'installing' | 'ready_to_restart' | string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  message: string;
}

export interface UpdateInstallResult {
  mode: string;
  message: string;
  filePath: string;
  willRestart: boolean;
}

export interface UpdaterSettings {
  repoOverride: string;
  autoCheckEnabled: boolean;
  includePrerelease: boolean;
  skippedVersion: string | null;
  lastCheckedAt: string | null;
}
