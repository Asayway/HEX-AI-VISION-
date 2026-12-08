import { useEffect } from 'react';
import {
  Boxes,
  Camera,
  CircleDot,
  ClipboardCheck,
  Cpu,
  Crosshair,
  GitCompare,
  History,
  LayoutDashboard,
  Moon,
  ScanLine,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import type { NavPageId } from '../types/vision';

export interface NavItem {
  id: NavPageId;
  labelTh: string;
  labelEn: string;
  shortLabel: string;
  group: 'overview' | 'modules' | 'quality' | 'system';
  icon: typeof LayoutDashboard;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    labelTh: 'แดชบอร์ดหลัก',
    labelEn: 'Main Dashboard',
    shortLabel: 'แดชบอร์ด',
    group: 'overview',
    icon: LayoutDashboard,
  },
  {
    id: 'fin-damage',
    labelTh: 'ตรวจสอบความเสียหายครีบ',
    labelEn: 'Fin Damage',
    shortLabel: 'Fin Damage',
    group: 'modules',
    icon: ScanLine,
  },
  {
    id: 'tube-position',
    labelTh: 'ตรวจสอบตำแหน่งท่อ',
    labelEn: 'Tube Position',
    shortLabel: 'Tube Position',
    group: 'modules',
    icon: Crosshair,
  },
  {
    id: 'return-bend',
    labelTh: 'ตรวจสอบ Return Bend',
    labelEn: 'Return Bend',
    shortLabel: 'Return Bend',
    group: 'modules',
    icon: GitCompare,
  },
  {
    id: 'tube-end-dent',
    labelTh: 'ตรวจสอบรอยบุบปลายท่อ',
    labelEn: 'Tube End Dent',
    shortLabel: 'Tube End Dent',
    group: 'modules',
    icon: CircleDot,
  },
  {
    id: 'pallet-counting',
    labelTh: 'นับชิ้นงานบนพาเลท',
    labelEn: 'Pallet Counting',
    shortLabel: 'Pallet Count',
    group: 'modules',
    icon: Boxes,
  },
  {
    id: 'pre-trial-checklist',
    labelTh: 'เช็กลิสต์ก่อนทดลองงานจริง',
    labelEn: 'Pre-Trial Checklist',
    shortLabel: 'เช็กลิสต์',
    group: 'quality',
    icon: ClipboardCheck,
  },
  {
    id: 'inspection-history',
    labelTh: 'ประวัติการตรวจสอบ',
    labelEn: 'Inspection History',
    shortLabel: 'ประวัติ',
    group: 'quality',
    icon: History,
  },
  {
    id: 'ai-models',
    labelTh: 'จัดการโมเดล AI',
    labelEn: 'AI Model Management',
    shortLabel: 'โมเดล AI',
    group: 'system',
    icon: Cpu,
  },
  {
    id: 'camera-config',
    labelTh: 'ตั้งค่ากล้อง',
    labelEn: 'Camera Configuration',
    shortLabel: 'ตั้งค่ากล้อง',
    group: 'system',
    icon: Camera,
  },
  {
    id: 'system-settings',
    labelTh: 'ตั้งค่าระบบ & คู่มือติดตั้ง',
    labelEn: 'System Settings',
    shortLabel: 'ตั้งค่าระบบ',
    group: 'system',
    icon: Settings,
  },
];

interface SidebarProps {
  activePage: NavPageId;
  onSelectPage: (page: NavPageId) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activePage,
  onSelectPage,
  darkMode,
  onToggleDarkMode,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);

  const groups: Array<{ key: NavItem['group']; title: string }> = [
    { key: 'overview', title: 'ภาพรวมการผลิต' },
    { key: 'modules', title: 'โมดูลตรวจสอบอิสระ (5 โมดูล)' },
    { key: 'quality', title: 'ควบคุมคุณภาพ & ประวัติ' },
    { key: 'system', title: 'การตั้งค่าระบบและฮาร์ดแวร์' },
  ];

  const navContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0">
          <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
            HE AI VISION PRO
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
            Lines HE1–HE5 · Quality Vision
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="ปิดเมนูนำทาง"
          className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto overscroll-contain px-3 py-3 space-y-5" aria-label="เมนูหลัก">
        {groups.map((grp) => (
          <div key={grp.key}>
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {grp.title}
            </div>
            <div className="space-y-1">
              {NAV_ITEMS.filter((i) => i.group === grp.key).map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectPage(item.id);
                      onCloseMobile();
                    }}
                    className={`w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate">{item.labelTh}</div>
                      <div
                        className={`text-[11px] truncate ${
                          active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.labelEn}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 pb-safe">
        <button
          type="button"
          onClick={onToggleDarkMode}
          className="w-full min-h-[42px] flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
        >
          <span className="flex items-center gap-2">
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{darkMode ? 'โหมดสว่าง (Light Theme)' : 'โหมดมืด (Dark Theme)'}</span>
          </span>
        </button>
        <div className="px-1 text-[11px] text-slate-500 dark:text-slate-400">
          PLC Reject: ปิดใช้งานเพื่อความปลอดภัย
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block lg:sticky lg:top-0 lg:h-screen w-68 shrink-0 no-print">
        {navContent}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[82vw] max-w-[300px] h-full shadow-xl">{navContent}</aside>
        </div>
      )}
    </>
  );
}
