import { create } from 'zustand';
import {
  UpdateCheckResult,
  UpdateInstallResult,
  UpdateProgressEvent,
  UpdaterSettings,
  UpdateStatus,
} from '../types/updater';
import {
  checkForGitHubUpdate,
  DEFAULT_GITHUB_REPO,
  downloadAndInstallUpdate,
  FALLBACK_APP_VERSION,
  getCurrentAppVersion,
  normalizeGitHubRepo,
  openExternalUrl,
  relaunchApp,
  subscribeUpdateProgress,
} from '../services/updaterService';

const STORAGE_KEY = 'dubstudio_updater_settings_v1';

const DEFAULT_SETTINGS: UpdaterSettings = {
  repoOverride: '',
  autoCheckEnabled: true,
  includePrerelease: false,
  skippedVersion: null,
  lastCheckedAt: null,
};

function loadSettings(): UpdaterSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {
    // ignore storage read errors
  }
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(settings: UpdaterSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage write errors
  }
}

interface UpdaterStoreState {
  currentVersion: string;
  settings: UpdaterSettings;
  status: UpdateStatus;
  updateInfo: UpdateCheckResult | null;
  progress: UpdateProgressEvent | null;
  installResult: UpdateInstallResult | null;
  error: string | null;
  isPopoverOpen: boolean;
  initialized: boolean;

  init: () => Promise<void>;
  setPopoverOpen: (open: boolean) => void;
  togglePopover: () => void;
  updateSettings: (patch: Partial<UpdaterSettings>) => { valid: boolean; error?: string };
  resetRepository: () => void;
  getEffectiveRepository: () => string;
  checkNow: (opts?: { silent?: boolean }) => Promise<void>;
  startDownloadAndInstall: (opts?: { isRecording?: boolean }) => Promise<void>;
  skipCurrentVersion: () => void;
  openReleasePage: () => Promise<void>;
  relaunch: () => Promise<void>;
}

let unlistenProgress: (() => void) | null = null;
let autoCheckScheduled = false;

export const useUpdaterStore = create<UpdaterStoreState>((set, get) => ({
  currentVersion: FALLBACK_APP_VERSION,
  settings: loadSettings(),
  status: 'idle',
  updateInfo: null,
  progress: null,
  installResult: null,
  error: null,
  isPopoverOpen: false,
  initialized: false,

  init: async () => {
    if (get().initialized) return;
    const version = await getCurrentAppVersion();
    set({ currentVersion: version, initialized: true });

    if (!unlistenProgress) {
      unlistenProgress = await subscribeUpdateProgress(event => {
        const nextStatus: UpdateStatus =
          event.stage === 'verifying'
            ? 'verifying'
            : event.stage === 'installing'
              ? 'installing'
              : event.stage === 'ready_to_restart'
                ? 'ready_to_restart'
                : 'downloading';
        set({ progress: event, status: nextStatus });
      });
    }

    if (!autoCheckScheduled && get().settings.autoCheckEnabled) {
      autoCheckScheduled = true;
      window.setTimeout(() => {
        get().checkNow({ silent: true });
      }, 3500);
    }
  },

  setPopoverOpen: (open) => set({ isPopoverOpen: open }),
  togglePopover: () => set(state => ({ isPopoverOpen: !state.isPopoverOpen })),

  getEffectiveRepository: () => {
    const override = get().settings.repoOverride.trim();
    if (!override) return DEFAULT_GITHUB_REPO;
    const norm = normalizeGitHubRepo(override);
    return norm.valid ? norm.repo : DEFAULT_GITHUB_REPO;
  },

  updateSettings: (patch) => {
    const current = get().settings;
    let nextRepoOverride = current.repoOverride;

    if (patch.repoOverride !== undefined) {
      const trimmed = patch.repoOverride.trim();
      if (!trimmed) {
        nextRepoOverride = '';
      } else {
        const norm = normalizeGitHubRepo(trimmed);
        if (!norm.valid) {
          return { valid: false, error: norm.error };
        }
        nextRepoOverride = norm.repo === DEFAULT_GITHUB_REPO ? '' : norm.repo;
      }
    }

    const nextSettings: UpdaterSettings = {
      ...current,
      ...patch,
      repoOverride: nextRepoOverride,
    };
    saveSettings(nextSettings);
    set({ settings: nextSettings });
    return { valid: true };
  },

  resetRepository: () => {
    const nextSettings: UpdaterSettings = {
      ...get().settings,
      repoOverride: '',
      skippedVersion: null,
    };
    saveSettings(nextSettings);
    set({ settings: nextSettings, error: null });
  },

  checkNow: async ({ silent = false } = {}) => {
    const state = get();
    if (
      state.status === 'checking' ||
      state.status === 'downloading' ||
      state.status === 'verifying' ||
      state.status === 'installing'
    ) {
      return;
    }

    const repo = state.getEffectiveRepository();
    if (!silent) {
      set({ status: 'checking', error: null });
    }

    try {
      const result = await checkForGitHubUpdate(repo, state.settings.includePrerelease);
      const nextSettings: UpdaterSettings = {
        ...get().settings,
        lastCheckedAt: result.checkedAt,
      };
      saveSettings(nextSettings);

      const skipped =
        silent &&
        nextSettings.skippedVersion &&
        nextSettings.skippedVersion === result.latestVersion;

      set({
        currentVersion: result.currentVersion,
        settings: nextSettings,
        updateInfo: result,
        error: null,
        status: result.hasUpdate && !skipped ? 'available' : result.hasUpdate && skipped ? 'idle' : 'up_to_date',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[Updater] Check failed:', err);
      if (!silent) {
        set({ status: 'error', error: message });
      }
    }
  },

  startDownloadAndInstall: async ({ isRecording = false } = {}) => {
    if (isRecording) {
      set({
        error: 'Сейчас идёт запись. Сначала остановите запись, чтобы безопасно обновить приложение.',
      });
      return;
    }

    const info = get().updateInfo;
    if (!info) return;

    if (!info.asset) {
      await get().openReleasePage();
      return;
    }

    set({
      status: 'downloading',
      error: null,
      installResult: null,
      progress: {
        stage: 'downloading',
        downloadedBytes: 0,
        totalBytes: info.asset.size || 0,
        percent: 0,
        message: 'Подготовка загрузки...',
      },
    });

    try {
      const result = await downloadAndInstallUpdate(info.asset, true);
      set({
        installResult: result,
        status: result.willRestart ? 'ready_to_restart' : 'available',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[Updater] Install failed:', err);
      set({ status: 'error', error: message, progress: null });
    }
  },

  skipCurrentVersion: () => {
    const info = get().updateInfo;
    if (!info) return;
    const nextSettings: UpdaterSettings = {
      ...get().settings,
      skippedVersion: info.latestVersion,
    };
    saveSettings(nextSettings);
    set({ settings: nextSettings, status: 'idle', isPopoverOpen: false });
  },

  openReleasePage: async () => {
    const info = get().updateInfo;
    const repo = get().getEffectiveRepository();
    const url = info?.releaseUrl || `https://github.com/${repo}/releases`;
    try {
      await openExternalUrl(url);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Не удалось открыть ссылку.' });
    }
  },

  relaunch: async () => {
    await relaunchApp();
  },
}));
