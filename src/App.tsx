import React, { useCallback, useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { NAV_ITEMS, Sidebar } from './components/Sidebar';
import { AIModelsPage } from './pages/AIModelsPage';
import { CameraConfigPage } from './pages/CameraConfigPage';
import { DashboardPage } from './pages/DashboardPage';
import { FinDamagePage } from './pages/FinDamagePage';
import { InspectionHistoryPage } from './pages/InspectionHistoryPage';
import { PalletCountingPage } from './pages/PalletCountingPage';
import { PreTrialChecklistPage } from './pages/PreTrialChecklistPage';
import { ReturnBendPage } from './pages/ReturnBendPage';
import { SystemSettingsPage } from './pages/SystemSettingsPage';
import { TubeEndDentPage } from './pages/TubeEndDentPage';
import { TubePositionPage } from './pages/TubePositionPage';
import { apiClient, type BootstrapPayload } from './services/apiClient';
import type { ModuleConfig, ModuleSlug, NavPageId } from './types/vision';

export default function App() {
  const [activePage, setActivePage] = useState<NavPageId>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('he_vision_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('he_vision_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiClient.getBootstrap();
      setBootstrap(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลระบบจากเซิร์ฟเวอร์ได้');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  const handleUpdateModuleConfig = async (slug: ModuleSlug, cfg: ModuleConfig) => {
    const updated = await apiClient.saveModuleConfig(slug, cfg);
    setBootstrap((prev) =>
      prev
        ? {
            ...prev,
            moduleConfigs: {
              ...prev.moduleConfigs,
              [slug]: updated,
            },
          }
        : prev
    );
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activePage);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 text-sm">
        กำลังเริ่มต้นระบบ HE AI VISION INSPECTION PRO...
      </div>
    );
  }

  if (loadError || !bootstrap) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 text-center space-y-3">
        <div className="text-base font-semibold text-red-700 dark:text-red-400">
          ไม่สามารถเชื่อมต่อ Backend API ได้
        </div>
        <div className="text-xs text-slate-600 dark:text-slate-400">{loadError}</div>
        <button
          type="button"
          onClick={loadBootstrap}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
        >
          ลองใหม่อีกครั้ง
        </button>
      </div>
    );
  }

  const getModelForModule = (slug: ModuleSlug) =>
    bootstrap.aiModels.find((m) => m.moduleSlug === slug);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Sidebar
        activePage={activePage}
        onSelectPage={setActivePage}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
        <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="เปิดเมนูนำทาง"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline">HE AI VISION PRO</span>
              <span aria-hidden="true" className="hidden sm:inline mx-1.5">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activeNav?.labelTh || 'แดชบอร์ดหลัก'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActivePage('pre-trial-checklist')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              เช็กลิสต์ก่อนทดลองงาน
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {activePage === 'dashboard' && (
            <DashboardPage
              productionLines={bootstrap.productionLines}
              partNumbers={bootstrap.partNumbers}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'fin-damage' && (
            <FinDamagePage
              config={bootstrap.moduleConfigs['fin-damage']}
              onUpdateConfig={(cfg) => handleUpdateModuleConfig('fin-damage', cfg)}
              productionLines={bootstrap.productionLines}
              partNumbers={bootstrap.partNumbers}
              aiModel={getModelForModule('fin-damage')}
              onNavigateToModels={() => setActivePage('ai-models')}
            />
          )}

          {activePage === 'tube-position' && (
            <TubePositionPage
              config={bootstrap.moduleConfigs['tube-position']}
              onUpdateConfig={(cfg) => handleUpdateModuleConfig('tube-position', cfg)}
              productionLines={bootstrap.productionLines}
              partNumbers={bootstrap.partNumbers}
              aiModel={getModelForModule('tube-position')}
              onNavigateToModels={() => setActivePage('ai-models')}
            />
          )}

          {activePage === 'return-bend' && (
            <ReturnBendPage
              config={bootstrap.moduleConfigs['return-bend']}
              onUpdateConfig={(cfg) => handleUpdateModuleConfig('return-bend', cfg)}
              productionLines={bootstrap.productionLines}
              partNumbers={bootstrap.partNumbers}
              aiModel={getModelForModule('return-bend')}
              onNavigateToModels={() => setActivePage('ai-models')}
            />
          )}

          {activePage === 'tube-end-dent' && (
            <TubeEndDentPage
              config={bootstrap.moduleConfigs['tube-end-dent']}
              onUpdateConfig={(cfg) => handleUpdateModuleConfig('tube-end-dent', cfg)}
              productionLines={bootstrap.productionLines}
              partNumbers={bootstrap.partNumbers}
              aiModel={getModelForModule('tube-end-dent')}
              onNavigateToModels={() => setActivePage('ai-models')}
            />
          )}

          {activePage === 'pallet-counting' && (
            <PalletCountingPage
              config={bootstrap.moduleConfigs['pallet-counting']}
              onUpdateConfig={(cfg) => handleUpdateModuleConfig('pallet-counting', cfg)}
              productionLines={bootstrap.productionLines}
              partNumbers={bootstrap.partNumbers}
              aiModel={getModelForModule('pallet-counting')}
              onNavigateToModels={() => setActivePage('ai-models')}
            />
          )}

          {activePage === 'pre-trial-checklist' && (
            <PreTrialChecklistPage
              productionLines={bootstrap.productionLines}
              partNumbers={bootstrap.partNumbers}
            />
          )}

          {activePage === 'inspection-history' && (
            <InspectionHistoryPage productionLines={bootstrap.productionLines} />
          )}

          {activePage === 'ai-models' && (
            <AIModelsPage
              models={bootstrap.aiModels}
              onModelsUpdated={(aiModels) =>
                setBootstrap((prev) => (prev ? { ...prev, aiModels } : prev))
              }
            />
          )}

          {activePage === 'camera-config' && (
            <CameraConfigPage
              cameras={bootstrap.cameras}
              productionLines={bootstrap.productionLines}
              onCamerasUpdated={(cameras) =>
                setBootstrap((prev) => (prev ? { ...prev, cameras } : prev))
              }
            />
          )}

          {activePage === 'system-settings' && (
            <SystemSettingsPage
              productionLines={bootstrap.productionLines}
              partNumbers={bootstrap.partNumbers}
              onPartNumbersUpdated={(partNumbers) =>
                setBootstrap((prev) => (prev ? { ...prev, partNumbers } : prev))
              }
            />
          )}
        </main>
      </div>
    </div>
  );
}
