import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { useUpdaterStore } from '../../store/useUpdaterStore';
import { DEFAULT_GITHUB_REPO } from '../../services/updaterService';

export const UpdatesSettingsTab: React.FC = () => {
  const {
    currentVersion,
    settings,
    status,
    updateInfo,
    error,
    updateSettings,
    resetRepository,
    getEffectiveRepository,
    checkNow,
    openReleasePage,
  } = useUpdaterStore();

  const [repoDraft, setRepoDraft] = useState(settings.repoOverride);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const effectiveRepo = getEffectiveRepository();
  const isBusy =
    status === 'checking' ||
    status === 'downloading' ||
    status === 'verifying' ||
    status === 'installing';

  const handleSaveRepo = () => {
    const res = updateSettings({ repoOverride: repoDraft });
    if (!res.valid) {
      setRepoError(res.error || 'Некорректный адрес репозитория.');
      setSavedNotice(false);
      return;
    }
    setRepoError(null);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleResetRepo = () => {
    resetRepository();
    setRepoDraft('');
    setRepoError(null);
  };

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="text-xs font-semibold text-zinc-400">Текущее состояние</div>
        <div className="bg-zinc-800/40 border border-white/5 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="text-sm font-semibold text-white tabular-nums">
              DubStudio Pro v{currentVersion}
            </div>
            <div className="text-xs text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>{effectiveRepo}</span>
              <span aria-hidden="true">·</span>
              <span>
                {settings.repoOverride ? 'Из настроек приложения' : 'Из конфигурации сборки'}
              </span>
            </div>
            {settings.lastCheckedAt && (
              <div className="text-[11px] text-zinc-500 tabular-nums">
                Последняя проверка:{' '}
                {new Date(settings.lastCheckedAt).toLocaleString('ru-RU', {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => checkNow()}
              disabled={isBusy}
              className="py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Проверить сейчас
            </button>
            <button
              type="button"
              onClick={openReleasePage}
              className="py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Релизы
            </button>
          </div>
        </div>

        {status === 'up_to_date' && (
          <div className="flex items-center gap-2 text-xs text-emerald-400">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Установлена последняя доступная версия.</span>
          </div>
        )}
        {status === 'available' && updateInfo && (
          <div className="flex items-center gap-2 text-xs text-indigo-300 tabular-nums">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Найдена новая версия v{updateInfo.latestVersion} — нажмите индикатор в шапке для установки.
            </span>
          </div>
        )}
        {status === 'error' && error && (
          <div className="flex items-start gap-2 text-xs text-rose-400">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="text-xs font-semibold text-zinc-400">Источник релизов GitHub</div>
        <div className="bg-zinc-800/40 border border-white/5 rounded-xl p-4 space-y-3">
          <div className="space-y-1.5">
            <label htmlFor="updater-repo-input" className="text-xs font-medium text-white block">
              Репозиторий (owner/repo или полная ссылка)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="updater-repo-input"
                type="text"
                value={repoDraft}
                onChange={e => {
                  setRepoDraft(e.target.value);
                  setRepoError(null);
                  setSavedNotice(false);
                }}
                placeholder={DEFAULT_GITHUB_REPO}
                className="flex-1 min-w-0 bg-zinc-950 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-500 font-mono focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={handleSaveRepo}
                className="py-2 px-3 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                Применить
              </button>
              {settings.repoOverride && (
                <button
                  type="button"
                  onClick={handleResetRepo}
                  className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                  title={`Сбросить к ${DEFAULT_GITHUB_REPO}`}
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
            {repoError && <p className="text-[11px] text-rose-400">{repoError}</p>}
            {savedNotice && <p className="text-[11px] text-emerald-400">Источник обновлён.</p>}
            <p className="text-[11px] text-zinc-500">
              Оставьте поле пустым, чтобы использовать репозиторий по умолчанию:{' '}
              <span className="font-mono text-zinc-400">{DEFAULT_GITHUB_REPO}</span>.
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="text-xs font-semibold text-zinc-400">Поведение проверки</div>
        <div className="bg-zinc-800/40 border border-white/5 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-white">Проверять обновления при запуске</div>
              <div className="text-[11px] text-zinc-400">
                Тихая фоновая проверка через несколько секунд после старта
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={settings.autoCheckEnabled}
                onChange={e => updateSettings({ autoCheckEnabled: e.target.checked })}
              />
              <div className="w-9 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-500" />
            </label>
          </div>

          <div className="h-px bg-white/5" />

          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-white">Предварительные релизы (pre-release)</div>
              <div className="text-[11px] text-zinc-400">
                Уведомлять о бета-сборках, помеченных как pre-release на GitHub
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={settings.includePrerelease}
                onChange={e => updateSettings({ includePrerelease: e.target.checked })}
              />
              <div className="w-9 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-500" />
            </label>
          </div>
        </div>
      </section>
    </div>
  );
};

export default UpdatesSettingsTab;
