import React from 'react';
import {
  Calculator,
  BookOpen,
  Plus,
  ExternalLink,
  ClipboardList,
  Compass,
  Zap,
  Cpu,
  Sparkles,
  Sun,
  Moon,
  Download,
  Upload,
} from 'lucide-react';
import { ViewMode, ReviewState } from '../types';

interface HeaderProps {
  currentView: ViewMode;
  onViewChange: (view: ViewMode) => void;
  reviewState: ReviewState;
  estimateCount: number;
  onOpenAddItemModal: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onExportProjectJson?: () => void;
  onImportProjectJson?: (file: File) => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentView,
  onViewChange,
  reviewState,
  estimateCount,
  onOpenAddItemModal,
  theme,
  onToggleTheme,
  onExportProjectJson,
  onImportProjectJson,
}) => {
  const importInputRef = React.useRef<HTMLInputElement>(null);
  const workflowTabs: {
    id: ViewMode;
    step: string;
    label: string;
    icon: React.ReactNode;
    activeClass: string;
  }[] = [
    {
      id: 'floor-plan',
      step: '1',
      label: 'Floor Plan',
      icon: <Compass className="w-3.5 h-3.5" />,
      activeClass:
        'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-600/25 dark:text-emerald-300 dark:border-emerald-500/40',
    },
    {
      id: 'inventory',
      step: '2',
      label: 'Inventory',
      icon: <ClipboardList className="w-3.5 h-3.5" />,
      activeClass:
        'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-600/25 dark:text-emerald-300 dark:border-emerald-500/40',
    },
    {
      id: 'building-load',
      step: '3',
      label: 'Building Load',
      icon: <Zap className="w-3.5 h-3.5" />,
      activeClass:
        'bg-cyan-100 text-cyan-900 border-cyan-400 dark:bg-cyan-600/25 dark:text-cyan-300 dark:border-cyan-500/40',
    },
    {
      id: 'mcb-db',
      step: '4',
      label: 'MCBDB',
      icon: <Cpu className="w-3.5 h-3.5" />,
      activeClass:
        'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-600/25 dark:text-emerald-300 dark:border-emerald-500/40',
    },
    {
      id: 'dsr-mapping',
      step: '5',
      label: 'DSR Suggest',
      icon: <Sparkles className="w-3.5 h-3.5" />,
      activeClass:
        'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-600/25 dark:text-emerald-300 dark:border-emerald-500/40',
    },
  ];

  return (
    <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0c1017]/95 backdrop-blur border-b border-slate-300 dark:border-slate-800 text-slate-900 dark:text-slate-100 no-print transition-colors duration-150">
      <div className="w-full px-3 sm:px-4">
        {/* Band 1: Ultra-compact Brand + Utility Actions (h-10) */}
        <div className="flex items-center justify-between h-10 gap-3 border-b border-slate-200 dark:border-slate-800/70">
          <button
            type="button"
            onClick={() => onViewChange('floor-plan')}
            className="flex items-center gap-2 min-w-0 group text-left"
            title="DSR PWD Electrical 2025"
          >
            <div className="w-8 h-8 rounded-full overflow-hidden bg-white border border-slate-300 dark:border-slate-600 shadow-xs shrink-0 flex items-center justify-center">
              <img
                src="/assets/aistudio/Gemini_Generated_Image_68wrif68wrif68wr_9cde722f.jpeg"
                alt="DSR PWD Electrical 2025 Logo"
                className="w-full h-full object-cover object-center scale-[1.36]"
              />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 shrink-0 group-hover:text-emerald-600 dark:group-hover:text-emerald-300 transition-colors">
                CPWD DSR 2025
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">|</span>
              <h1 className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate hidden sm:block">
                Delhi Schedule of Rates (E&amp;M) · Electrical Load, MCBDB &amp; BOQ
              </h1>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {onImportProjectJson && (
              <>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onImportProjectJson(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="flex items-center gap-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/90 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-medium px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  title="Import saved project JSON backup"
                >
                  <Upload className="w-3 h-3 text-sky-700 dark:text-sky-400" />
                  <span className="hidden lg:inline">Import JSON</span>
                </button>
              </>
            )}

            {onExportProjectJson && (
              <button
                type="button"
                onClick={onExportProjectJson}
                className="flex items-center gap-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/90 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-medium px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Download full project backup as JSON"
              >
                <Download className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
                <span className="hidden lg:inline">Export JSON</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to high-contrast light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to High-Contrast Light Mode (Print / Document Prep)' : 'Switch to Dark Mode'}
              className="flex items-center gap-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/90 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-semibold px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3 h-3 text-amber-500 dark:text-amber-400" />
                  <span className="hidden md:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3 h-3 text-indigo-700" />
                  <span className="hidden md:inline">Dark</span>
                </>
              )}
            </button>

            <button
              onClick={onOpenAddItemModal}
              className="flex items-center gap-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/90 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-medium px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0"
              title="Add Custom DSR Item"
            >
              <Plus className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
              <span className="hidden md:inline">Add Item</span>
            </button>
          </div>
        </div>

        {/* Band 2: Unified Single-Row Workflow & Section Switcher (h-9) */}
        <nav
          aria-label="Primary sections"
          className="flex items-center justify-between gap-2 h-9 overflow-x-auto no-scrollbar"
        >
          {/* Left: 5-Step Engineering Workflow */}
          <div className="flex items-center gap-1 shrink-0">
            {workflowTabs.map((tab) => {
              const isActive = currentView === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => onViewChange(tab.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? tab.activeClass
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50 font-medium'
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] font-bold ${
                      isActive ? 'text-current' : 'text-slate-500 dark:text-slate-500'
                    }`}
                  >
                    {tab.step}.
                  </span>
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <span className="h-4 w-px bg-slate-300 dark:bg-slate-800 shrink-0" aria-hidden="true" />

          {/* Right: DSR 2025, BOQ & Original PDF */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => onViewChange('catalog')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] border transition-colors whitespace-nowrap shrink-0 ${
                currentView === 'catalog'
                  ? 'bg-emerald-100 text-emerald-900 border-emerald-400 font-semibold dark:bg-emerald-600/20 dark:text-emerald-300 dark:border-emerald-500/30'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50 font-medium'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>DSR 2025</span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                ({reviewState.totalActive.toLocaleString()})
              </span>
            </button>

            <button
              onClick={() => onViewChange('estimate')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] border transition-colors whitespace-nowrap shrink-0 ${
                currentView === 'estimate'
                  ? 'bg-blue-100 text-blue-900 border-blue-400 font-semibold dark:bg-blue-600/20 dark:text-blue-300 dark:border-blue-500/30'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50 font-medium'
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>BOQ Estimate</span>
              {estimateCount > 0 && (
                <span className="px-1.5 py-0 text-[10px] bg-blue-600 text-white dark:bg-blue-500/30 dark:text-blue-200 rounded font-mono font-semibold tabular-nums">
                  {estimateCount}
                </span>
              )}
            </button>

            <button
              onClick={() => onViewChange('pdf-viewer')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] border transition-colors whitespace-nowrap shrink-0 ${
                currentView === 'pdf-viewer'
                  ? 'bg-purple-100 text-purple-900 border-purple-400 font-semibold dark:bg-purple-600/20 dark:text-purple-300 dark:border-purple-500/30'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50 font-medium'
              }`}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
          </div>
        </nav>
      </div>
    </header>
  );
};
