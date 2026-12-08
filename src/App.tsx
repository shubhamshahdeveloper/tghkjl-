/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { CompareScreen } from './components/screens/CompareScreen';
import { EditorWorkspace } from './components/screens/EditorWorkspace';
import { GenerateVariantsScreen } from './components/screens/GenerateVariantsScreen';
import { LandingScreen } from './components/screens/LandingScreen';
import { MissionSetupScreen } from './components/screens/MissionSetupScreen';
import { ReferencesScreen } from './components/screens/ReferencesScreen';
import { ReportScreen } from './components/screens/ReportScreen';
import { AppScreen, useHabiForgeStore } from './store/useHabiForgeStore';

const NAV_ITEMS: { id: AppScreen; label: string }[] = [
  { id: 'landing', label: 'Overview' },
  { id: 'mission', label: 'Mission' },
  { id: 'generate', label: 'Generate' },
  { id: 'editor', label: 'Editor' },
  { id: 'compare', label: 'Compare' },
  { id: 'report', label: 'Report' },
  { id: 'references', label: 'References' },
];

export default function App() {
  const activeScreen = useHabiForgeStore((s) => s.activeScreen);
  const setScreen = useHabiForgeStore((s) => s.setScreen);
  const loadSavedLayouts = useHabiForgeStore((s) => s.loadSavedLayouts);
  const toastMessage = useHabiForgeStore((s) => s.toastMessage);
  const clearToast = useHabiForgeStore((s) => s.clearToast);

  useEffect(() => {
    loadSavedLayouts();
  }, [loadSavedLayouts]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(clearToast, 4000);
    return () => clearTimeout(t);
  }, [toastMessage, clearToast]);

  const isEditor = activeScreen === 'editor';

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      {/* Unified 44px CAD Top Bar for all workspace screens outside the self-contained Editor */}
      {!isEditor && (
        <header className="no-print h-[44px] px-4 bg-[var(--panel)] border-b border-[var(--line)] flex items-center justify-between gap-8 shrink-0">
          <button
            type="button"
            onClick={() => setScreen('landing')}
            className="text-[13px] font-semibold tracking-tight text-[var(--text)] whitespace-nowrap shrink-0"
          >
            HabiForge
          </button>

          <nav className="flex items-center gap-5 overflow-x-auto text-[13px]">
            {NAV_ITEMS.map((item) => {
              const active = activeScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScreen(item.id)}
                  className={`h-[44px] flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[var(--accent)] text-[var(--text)] font-medium'
                      : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setScreen('mission')}
              className="px-3 py-1.5 bg-[var(--accent)] hover:bg-[#D4C598] text-[#141413] font-medium text-[12px] rounded-[3px] transition-colors whitespace-nowrap shrink-0"
            >
              New Mission
            </button>
          </div>
        </header>
      )}

      {/* Main Screen Content */}
      <main className="flex-1 min-h-0">
        {activeScreen === 'landing' && <LandingScreen />}
        {activeScreen === 'mission' && <MissionSetupScreen />}
        {activeScreen === 'generate' && <GenerateVariantsScreen />}
        {activeScreen === 'editor' && <EditorWorkspace />}
        {activeScreen === 'compare' && <CompareScreen />}
        {activeScreen === 'report' && <ReportScreen />}
        {activeScreen === 'references' && <ReferencesScreen />}
      </main>

      {/* Non-blocking Toast */}
      {toastMessage && (
        <div className="no-print fixed bottom-4 right-4 z-50 flex items-center gap-2 px-4 py-2 bg-[var(--panel)] border border-[var(--line)] text-[12px] text-[var(--text)] rounded-[3px]">
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={clearToast}
            className="text-[var(--muted)] hover:text-[var(--text)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
