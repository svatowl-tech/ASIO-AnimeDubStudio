import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Activity } from 'lucide-react';
import { cn, getGlobalAudioSettings } from '../lib/utils';
import AudioDeviceManager from './AudioDeviceManager';
import { HotkeySettings } from './HotkeySettings';
import { UpdatesSettingsTab } from './settings/UpdatesSettingsTab';
import { SettingsTab, useUIState } from '../contexts/UIContext';
import { useProjectData } from '../contexts/ProjectContext';

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: 'general', label: 'Основные' },
  { id: 'hotkeys', label: 'Клавиши' },
  { id: 'updates', label: 'Обновления' },
];

const SettingsModal: React.FC = () => {
  const { activeModal, setActiveModal, settingsTab, setSettingsTab } = useUIState();
  const { project, setProject, handleSaveProject } = useProjectData();
  const show = activeModal === 'settings';

  const onClose = () => setActiveModal(null);

  const onProjectUpdate = (updates: any) => {
    setProject(prev => prev ? { ...prev, ...updates } : null);
  };

  const onStartCalibration = () => {
    setActiveModal('calibration' as any);
  };

  const isWideTab = settingsTab === 'updates';

  return (
    <AnimatePresence>
      {show && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className={cn(
              'relative w-full bg-zinc-900 border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh] transition-[max-width] duration-200',
              isWideTab ? 'max-w-2xl' : 'max-w-lg'
            )}
          >
            <div className="px-6 pt-5 pb-3 border-b border-white/5 flex-shrink-0 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">Настройки</h2>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 hover:bg-white/5 rounded-lg transition-colors text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Закрыть настройки"
                >
                  <Plus className="w-6 h-6 rotate-45" />
                </button>
              </div>

              <div className="flex items-center gap-1 p-1 bg-zinc-950/70 rounded-lg overflow-x-auto no-scrollbar">
                {SETTINGS_TABS.map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSettingsTab(tab.id)}
                    className={cn(
                      'px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                      settingsTab === tab.id
                        ? 'bg-zinc-800 text-white shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-6 space-y-6 flex-1 min-h-0 overflow-y-auto custom-scrollbar">
              {settingsTab === 'general' && (
                <>
                  <section>
                    <AudioDeviceManager 
                      settings={project?.audioSettings || getGlobalAudioSettings()}
                      onSettingsChange={(newSettings) => {
                        onProjectUpdate({ audioSettings: newSettings });
                      }}
                    />
                  </section>
                  <section>
                    <label className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 mb-3 block">Обработка при записи</label>
                    <div className="space-y-4 bg-zinc-800/50 p-4 rounded-xl border border-white/5">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-xs font-bold text-white">Лимитер (защита от перегруза)</div>
                          <div className="text-[10px] text-zinc-500">Срезает пики громкости перед записью на таймлайн</div>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input 
                            type="checkbox" 
                            className="sr-only peer"
                            checked={project?.audioSettings?.limiterEnabled ?? false}
                            onChange={(e) => {
                              const settings = project?.audioSettings || {};
                              onProjectUpdate({ audioSettings: { ...settings, limiterEnabled: e.target.checked } });
                            }}
                          />
                          <div className="w-9 h-5 bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-500"></div>
                        </label>
                      </div>
                      {project?.audioSettings?.limiterEnabled && (
                        <div className="space-y-2 pt-2 border-t border-white/5">
                          <div className="flex justify-between text-[10px] font-bold text-zinc-500 uppercase tracking-tighter">
                            <span>Порог (Threshold)</span>
                            <span>{project?.audioSettings?.limiterThreshold ?? -9} дБ</span>
                          </div>
                          <input 
                            type="range" 
                            min="-30" 
                            max="0" 
                            step="1"
                            value={project?.audioSettings?.limiterThreshold ?? -9}
                            onChange={(e) => {
                              const settings = project?.audioSettings || {};
                              onProjectUpdate({ audioSettings: { ...settings, limiterThreshold: parseFloat(e.target.value) } });
                            }}
                            className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-indigo-500" 
                          />
                        </div>
                      )}
                    </div>
                  </section>
                  <section>
                    <label className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 mb-3 block">Компенсация задержки</label>
                    <div className="space-y-4">
                      <div className="bg-zinc-800/50 border border-white/5 p-4 rounded-xl">
                        <div className="flex justify-between items-center mb-4">
                          <div>
                            <div className="text-xs font-bold text-white">Системное смещение</div>
                            <div className="text-[10px] text-zinc-500">Компенсирует задержку записи</div>
                          </div>
                          <div className="text-xl font-black text-indigo-400 font-mono tabular-nums">{project?.audioOffsetMs || 0} мс</div>
                        </div>
                        
                        <button 
                          onClick={onStartCalibration}
                          className="w-full py-2 bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 rounded-lg text-[10px] font-bold text-indigo-400 flex items-center justify-center gap-2 transition-all cursor-pointer"
                        >
                          <Activity className="w-3 h-3" /> Запустить калибровку
                        </button>
                      </div>

                      <div className="space-y-2">
                        <div className="flex justify-between text-[10px] font-bold text-zinc-500 uppercase tracking-tighter">
                          <span>Ручная настройка</span>
                          <span className="tabular-nums">{project?.audioOffsetMs || 0} мс</span>
                        </div>
                        <input 
                          type="range" 
                          min="-500" 
                          max="500" 
                          step="1"
                          value={project?.audioOffsetMs || 0}
                          onChange={(e) => onProjectUpdate({ audioOffsetMs: parseInt(e.target.value) })}
                          className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-indigo-500" 
                        />
                      </div>
                    </div>
                  </section>
                  <section>
                    <label className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 mb-3 block">Навигация</label>
                    <div className="bg-zinc-800/50 p-4 rounded-xl border border-white/5 space-y-4">
                      <div className="space-y-2">
                        <div className="flex justify-between text-[10px] font-bold text-zinc-500 uppercase tracking-tighter">
                          <span>Предпрослушивание при клике (Pre-roll)</span>
                          <span className="tabular-nums">{project?.audioSettings?.prerollSeconds || 3} сек</span>
                        </div>
                        <input 
                          type="range" 
                          min="0" 
                          max="10" 
                          step="0.5"
                          value={project?.audioSettings?.prerollSeconds || 3}
                          onChange={(e) => {
                            const settings = project?.audioSettings || {};
                            onProjectUpdate({ audioSettings: { ...settings, prerollSeconds: parseFloat(e.target.value) } });
                          }}
                          className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-indigo-500" 
                        />
                      </div>
                    </div>
                  </section>
                </>
              )}

              {settingsTab === 'hotkeys' && (
                <section>
                  <HotkeySettings 
                    keyMap={project?.audioSettings?.keyMap || getGlobalAudioSettings().keyMap!}
                    onChange={(newKeyMap) => {
                      const settings = project?.audioSettings || getGlobalAudioSettings();
                      onProjectUpdate({ audioSettings: { ...settings, keyMap: newKeyMap } });
                    }}
                  />
                </section>
              )}

              {settingsTab === 'updates' && <UpdatesSettingsTab />}
            </div>

            <div className="px-6 py-4 bg-zinc-800/50 border-t border-white/5 flex justify-end gap-3 flex-shrink-0">
              {settingsTab === 'general' || settingsTab === 'hotkeys' ? (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-2 rounded-lg font-semibold text-xs text-zinc-300 hover:bg-white/5 transition-all cursor-pointer"
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      handleSaveProject();
                    }}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-lg font-semibold text-xs text-white transition-all cursor-pointer"
                  >
                    Сохранить
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg font-semibold text-xs text-white transition-all cursor-pointer"
                >
                  Готово
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default SettingsModal;
