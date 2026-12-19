import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowDownCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCcw,
  Settings2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import { useUpdaterStore } from '../../store/useUpdaterStore';
import { useUIState } from '../../contexts/UIContext';
import { formatAssetKindLabel, formatBytes, isTauriDesktop } from '../../services/updaterService';
import { cn } from '../../lib/utils';

interface UpdateHeaderControlProps {
  isRecording?: boolean;
}

function formatDateRu(iso?: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const UpdateHeaderControl: React.FC<UpdateHeaderControlProps> = ({ isRecording = false }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const { openSettingsTab } = useUIState();
  const {
    currentVersion,
    settings,
    status,
    updateInfo,
    progress,
    installResult,
    error,
    isPopoverOpen,
    init,
    togglePopover,
    setPopoverOpen,
    checkNow,
    startDownloadAndInstall,
    skipCurrentVersion,
    openReleasePage,
    relaunch,
    getEffectiveRepository,
  } = useUpdaterStore();

  useEffect(() => {
    init();
  }, [init]);

  useEffect(() => {
    if (!isPopoverOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isPopoverOpen, setPopoverOpen]);

  const hasAvailableUpdate =
    status === 'available' ||
    status === 'downloading' ||
    status === 'verifying' ||
    status === 'installing' ||
    status === 'ready_to_restart';

  const isBusy =
    status === 'checking' ||
    status === 'downloading' ||
    status === 'verifying' ||
    status === 'installing';

  const handleTriggerClick = () => {
    const willOpen = !isPopoverOpen;
    togglePopover();
    if (willOpen && status === 'idle') {
      checkNow();
    }
  };

  const repo = getEffectiveRepository();
  const isDesktop = isTauriDesktop();

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={handleTriggerClick}
        className={cn(
          'h-9 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70',
          hasAvailableUpdate
            ? 'bg-indigo-600/20 text-indigo-300 hover:bg-indigo-600/30 border border-indigo-500/30'
            : status === 'error'
              ? 'text-rose-400 hover:bg-white/5 border border-transparent'
              : 'text-zinc-400 hover:text-white hover:bg-white/5 border border-transparent'
        )}
        title={
          hasAvailableUpdate && updateInfo
            ? `Доступна версия v${updateInfo.latestVersion}`
            : `Обновления приложения (текущая v${currentVersion})`
        }
        aria-expanded={isPopoverOpen}
        aria-label="Обновления приложения"
      >
        {isBusy ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        ) : status === 'ready_to_restart' ? (
          <RotateCcw className="w-4 h-4 text-emerald-400 shrink-0" />
        ) : hasAvailableUpdate ? (
          <ArrowDownCircle className="w-4 h-4 shrink-0" />
        ) : status === 'error' ? (
          <AlertCircle className="w-4 h-4 shrink-0" />
        ) : (
          <RefreshCw className="w-4 h-4 shrink-0" />
        )}

        {hasAvailableUpdate && updateInfo ? (
          <span className="font-mono tabular-nums">v{updateInfo.latestVersion}</span>
        ) : status === 'downloading' && progress ? (
          <span className="font-mono tabular-nums">{progress.percent}%</span>
        ) : null}
      </button>

      <AnimatePresence>
        {isPopoverOpen && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="absolute right-0 top-12 w-80 sm:w-96 bg-zinc-900 border border-white/10 rounded-xl shadow-2xl z-[220] overflow-hidden flex flex-col"
            role="dialog"
            aria-label="Окно обновлений"
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white">Обновления</div>
                <div className="text-[11px] text-zinc-400 flex items-center gap-1.5 tabular-nums truncate">
                  <span>v{currentVersion}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{repo}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPopoverOpen(false);
                  openSettingsTab('updates');
                }}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors shrink-0"
                title="Открыть настройки обновлений"
              >
                <Settings2 className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 space-y-3 max-h-[60vh] overflow-y-auto custom-scrollbar">
              {status === 'checking' && (
                <div className="py-5 flex flex-col items-center gap-2 text-center">
                  <Loader2 className="w-5 h-5 text-indigo-400 animate-spin" />
                  <p className="text-xs text-zinc-300">Проверка релизов на GitHub...</p>
                </div>
              )}

              {status === 'up_to_date' && (
                <div className="py-3 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">Установлена последняя версия</p>
                      <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                        DubStudio Pro v{currentVersion}
                        {settings.lastCheckedAt
                          ? ` · проверено ${new Date(settings.lastCheckedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
                          : ''}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {status === 'idle' && (
                <div className="py-2 space-y-2">
                  <p className="text-xs text-zinc-300">
                    {updateInfo?.hasUpdate
                      ? `Версия v${updateInfo.latestVersion} была пропущена. Вы можете проверить или установить её сейчас.`
                      : 'Нажмите «Проверить сейчас», чтобы запросить свежие релизы с GitHub.'}
                  </p>
                </div>
              )}

              {status === 'error' && (
                <div className="space-y-2.5">
                  <div className="flex items-start gap-2.5 text-rose-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <p className="text-xs leading-relaxed">{error || 'Не удалось проверить обновления.'}</p>
                  </div>
                </div>
              )}

              {updateInfo?.hasUpdate &&
                (status === 'available' ||
                  status === 'downloading' ||
                  status === 'verifying' ||
                  status === 'installing' ||
                  status === 'ready_to_restart' ||
                  status === 'idle') && (
                  <div className="space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="text-sm font-semibold text-white tabular-nums">
                        v{currentVersion} → v{updateInfo.latestVersion}
                      </div>
                      {updateInfo.publishedAt && (
                        <span className="text-[11px] text-zinc-400 whitespace-nowrap tabular-nums">
                          {formatDateRu(updateInfo.publishedAt)}
                        </span>
                      )}
                    </div>

                    {updateInfo.asset && (
                      <div className="text-[11px] text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>{formatAssetKindLabel(updateInfo.asset.kind)}</span>
                        {updateInfo.asset.size > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{formatBytes(updateInfo.asset.size)}</span>
                          </>
                        )}
                        {updateInfo.asset.sha256 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              SHA-256
                            </span>
                          </>
                        )}
                      </div>
                    )}

                    {updateInfo.releaseNotes.trim() && (
                      <div className="bg-zinc-950/70 rounded-lg p-3 max-h-40 overflow-y-auto custom-scrollbar text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">
                        {updateInfo.releaseNotes.trim()}
                      </div>
                    )}

                    {(status === 'downloading' || status === 'verifying' || status === 'installing') && progress && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-zinc-300 tabular-nums">
                          <span>{progress.message}</span>
                          <span>
                            {progress.totalBytes > 0
                              ? `${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)} · ${progress.percent}%`
                              : formatBytes(progress.downloadedBytes)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-500 transition-[width] duration-150"
                            style={{ width: `${progress.totalBytes > 0 ? progress.percent : 35}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {status === 'ready_to_restart' && (
                      <div className="flex items-start gap-2 text-xs text-emerald-300">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{installResult?.message || 'Обновление готово. Перезапустите приложение.'}</span>
                      </div>
                    )}

                    {installResult && status === 'available' && (
                      <div className="flex items-start gap-2 text-xs text-amber-300">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{installResult.message}</span>
                      </div>
                    )}

                    {error && (
                      <div className="flex items-start gap-2 text-xs text-amber-300">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                      </div>
                    )}

                    {!isDesktop && status === 'available' && (
                      <p className="text-[11px] text-zinc-400">
                        В браузерной версии кнопка откроет скачивание файла релиза с GitHub.
                      </p>
                    )}
                  </div>
                )}
            </div>

            {/* Footer actions */}
            <div className="px-4 py-3 border-t border-white/10 bg-zinc-950/50 flex flex-wrap items-center justify-between gap-2">
              {status === 'ready_to_restart' ? (
                <button
                  type="button"
                  onClick={relaunch}
                  className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Перезапустить сейчас
                </button>
              ) : updateInfo?.hasUpdate && (status === 'available' || status === 'idle') ? (
                <>
                  <button
                    type="button"
                    onClick={() => startDownloadAndInstall({ isRecording })}
                    className="flex-1 py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <ArrowDownCircle className="w-3.5 h-3.5" />
                    {isDesktop && updateInfo.asset ? 'Скачать и обновить' : 'Скачать релиз'}
                  </button>
                  <button
                    type="button"
                    onClick={skipCurrentVersion}
                    className="py-2 px-2.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Пропустить
                  </button>
                  <button
                    type="button"
                    onClick={openReleasePage}
                    className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                    title="Открыть релиз на GitHub"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => checkNow()}
                    disabled={isBusy}
                    className="flex-1 py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    {status === 'error' ? 'Повторить' : 'Проверить сейчас'}
                  </button>
                  <button
                    type="button"
                    onClick={openReleasePage}
                    className="py-2 px-2.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                    title="Открыть страницу релизов"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Релизы
                  </button>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default UpdateHeaderControl;
