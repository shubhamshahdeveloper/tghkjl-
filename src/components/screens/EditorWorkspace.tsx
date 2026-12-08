import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FileUp,
  Link2,
  Lock,
  Maximize2,
  MousePointer2,
  Move,
  Plus,
  Redo2,
  RotateCw,
  Ruler,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Unlock,
  Wrench,
  X,
} from 'lucide-react';
import { STARTER_TEMPLATES } from '../../engine/plan2dHelpers';
import {
  ALL_ZONE_TYPES,
  computeRequiredZoneVolume,
  EXIT_HATCH_COLOR,
  HABITAT_RULES,
  ZONE_META,
} from '../../engine/rulesEngine';
import {
  type AppScreen,
  useHabiForgeStore,
  ZONE_SHORTCUT_ORDER,
} from '../../store/useHabiForgeStore';
import type { HabitatZone, IssueSeverity, ValidationIssue } from '../../types/habitat';
import { BlueprintImportModal } from '../viewport/BlueprintImportModal';
import { CommandPaletteModal } from '../viewport/CommandPaletteModal';
import { CustomZoneModal } from '../viewport/CustomZoneModal';
import { Habitat2DPlan } from '../viewport/Habitat2DPlan';
import { Habitat3DViewport } from '../viewport/Habitat3DViewport';
import { SimulationChecksDrawer } from '../viewport/SimulationChecksDrawer';

interface RuleGroup {
  ruleName: string;
  severity: IssueSeverity;
  category: string;
  source: string;
  items: ValidationIssue[];
}

const EDITOR_NAV_TABS: { id: AppScreen; label: string }[] = [
  { id: 'landing', label: 'Overview' },
  { id: 'mission', label: 'Mission' },
  { id: 'generate', label: 'Generate' },
  { id: 'editor', label: 'Editor' },
  { id: 'compare', label: 'Compare' },
  { id: 'report', label: 'Report' },
  { id: 'references', label: 'References' },
];

export const EditorWorkspace: React.FC = () => {
  const layout = useHabiForgeStore((s) => s.layout);
  const validation = useHabiForgeStore((s) => s.validation);
  const history = useHabiForgeStore((s) => s.history);
  const future = useHabiForgeStore((s) => s.future);
  const savedLayouts = useHabiForgeStore((s) => s.savedLayouts);
  const selectedId = useHabiForgeStore((s) => s.selectedId);
  const selectedKind = useHabiForgeStore((s) => s.selectedKind);
  const selectedZoneIds = useHabiForgeStore((s) => s.selectedZoneIds);
  const lastAutosavedAt = useHabiForgeStore((s) => s.lastAutosavedAt);
  const viewMode = useHabiForgeStore((s) => s.viewMode);
  const editorTool = useHabiForgeStore((s) => s.editorTool);
  const cameraPreset = useHabiForgeStore((s) => s.cameraPreset);

  const snapEnabled = useHabiForgeStore((s) => s.snapEnabled);
  const showGrid = useHabiForgeStore((s) => s.showGrid);
  const showLabels = useHabiForgeStore((s) => s.showLabels);
  const showMeasurements = useHabiForgeStore((s) => s.showMeasurements);
  const showAstronaut = useHabiForgeStore((s) => s.showAstronaut);
  const cutawayView = useHabiForgeStore((s) => s.cutawayView);
  const cameraFov = useHabiForgeStore((s) => s.cameraFov);
  const explodedView = useHabiForgeStore((s) => s.explodedView);
  const noiseHeatmap = useHabiForgeStore((s) => s.noiseHeatmap);
  const emergencyMode = useHabiForgeStore((s) => s.emergencyMode);
  const reduceMotion = useHabiForgeStore((s) => s.reduceMotion);
  const hiddenZoneTypes = useHabiForgeStore((s) => s.hiddenZoneTypes);

  const optimizerOpen = useHabiForgeStore((s) => s.optimizerOpen);
  const optimizationCandidates = useHabiForgeStore((s) => s.optimizationCandidates);
  const previewCandidateId = useHabiForgeStore((s) => s.previewCandidateId);
  const scoreAnimation = useHabiForgeStore((s) => s.scoreAnimation);
  const firstPersonMode = useHabiForgeStore((s) => s.firstPersonMode);
  const cinematicPhase = useHabiForgeStore((s) => s.cinematicPhase);
  const activeSimTool = useHabiForgeStore((s) => s.activeSimTool);
  const crewDayHour = useHabiForgeStore((s) => s.crewDayHour);
  const crewDayPlaying = useHabiForgeStore((s) => s.crewDayPlaying);
  const commandPaletteOpen = useHabiForgeStore((s) => s.commandPaletteOpen);
  const blueprintModalOpen = useHabiForgeStore((s) => s.blueprintModalOpen);
  const customZoneModalOpen = useHabiForgeStore((s) => s.customZoneModalOpen);
  const workflowGuideDismissed = useHabiForgeStore((s) => s.workflowGuideDismissed);

  const selectItem = useHabiForgeStore((s) => s.selectItem);
  const setDragPaletteZoneType = useHabiForgeStore((s) => s.setDragPaletteZoneType);
  const setViewMode = useHabiForgeStore((s) => s.setViewMode);
  const setEditorTool = useHabiForgeStore((s) => s.setEditorTool);
  const setActiveSimTool = useHabiForgeStore((s) => s.setActiveSimTool);
  const stopAllSimulations = useHabiForgeStore((s) => s.stopAllSimulations);
  const setCrewDayHour = useHabiForgeStore((s) => s.setCrewDayHour);
  const startCinematicEnter = useHabiForgeStore((s) => s.startCinematicEnter);
  const startCinematicExit = useHabiForgeStore((s) => s.startCinematicExit);
  const setCameraPreset = useHabiForgeStore((s) => s.setCameraPreset);
  const focusPosition = useHabiForgeStore((s) => s.focusPosition);
  const toggleSnap = useHabiForgeStore((s) => s.toggleSnap);
  const toggleGrid = useHabiForgeStore((s) => s.toggleGrid);
  const toggleLabels = useHabiForgeStore((s) => s.toggleLabels);
  const toggleMeasurements = useHabiForgeStore((s) => s.toggleMeasurements);
  const toggleAstronaut = useHabiForgeStore((s) => s.toggleAstronaut);
  const toggleCutawayView = useHabiForgeStore((s) => s.toggleCutawayView);
  const setCameraFov = useHabiForgeStore((s) => s.setCameraFov);
  const toggleExplodedView = useHabiForgeStore((s) => s.toggleExplodedView);
  const toggleNoiseHeatmap = useHabiForgeStore((s) => s.toggleNoiseHeatmap);
  const toggleEmergencyMode = useHabiForgeStore((s) => s.toggleEmergencyMode);
  const toggleReduceMotion = useHabiForgeStore((s) => s.toggleReduceMotion);
  const toggleZoneVisibility = useHabiForgeStore((s) => s.toggleZoneVisibility);
  const setCommandPaletteOpen = useHabiForgeStore((s) => s.setCommandPaletteOpen);
  const setBlueprintModalOpen = useHabiForgeStore((s) => s.setBlueprintModalOpen);
  const setCustomZoneModalOpen = useHabiForgeStore((s) => s.setCustomZoneModalOpen);
  const dismissWorkflowGuide = useHabiForgeStore((s) => s.dismissWorkflowGuide);

  const pushHistorySnapshot = useHabiForgeStore((s) => s.pushHistorySnapshot);
  const updateMissionLive = useHabiForgeStore((s) => s.updateMissionLive);
  const updateZone = useHabiForgeStore((s) => s.updateZone);
  const updateModule = useHabiForgeStore((s) => s.updateModule);
  const deleteModule = useHabiForgeStore((s) => s.deleteModule);
  const nudgeSelectedZones = useHabiForgeStore((s) => s.nudgeSelectedZones);
  const rotateSelectedZones = useHabiForgeStore((s) => s.rotateSelectedZones);
  const addZone = useHabiForgeStore((s) => s.addZone);
  const deleteZones = useHabiForgeStore((s) => s.deleteZones);
  const duplicateZones = useHabiForgeStore((s) => s.duplicateZones);
  const copySelectedZones = useHabiForgeStore((s) => s.copySelectedZones);
  const pasteClipboardZones = useHabiForgeStore((s) => s.pasteClipboardZones);
  const toggleZonesLock = useHabiForgeStore((s) => s.toggleZonesLock);
  const applyStarterTemplate = useHabiForgeStore((s) => s.applyStarterTemplate);
  const addModule = useHabiForgeStore((s) => s.addModule);
  const updateHatch = useHabiForgeStore((s) => s.updateHatch);
  const toggleHatchBlocked = useHabiForgeStore((s) => s.toggleHatchBlocked);
  const toggleHatchExit = useHabiForgeStore((s) => s.toggleHatchExit);
  const undo = useHabiForgeStore((s) => s.undo);
  const redo = useHabiForgeStore((s) => s.redo);

  const runOptimizer = useHabiForgeStore((s) => s.runOptimizer);
  const closeOptimizer = useHabiForgeStore((s) => s.closeOptimizer);
  const setPreviewCandidate = useHabiForgeStore((s) => s.setPreviewCandidate);
  const acceptOptimization = useHabiForgeStore((s) => s.acceptOptimization);
  const saveAutosaveDraft = useHabiForgeStore((s) => s.saveAutosaveDraft);
  const saveCurrentLayout = useHabiForgeStore((s) => s.saveCurrentLayout);
  const importLayoutJson = useHabiForgeStore((s) => s.importLayoutJson);
  const setScreen = useHabiForgeStore((s) => s.setScreen);

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [issueFilter, setIssueFilter] = useState<'all' | 'critical' | 'warning' | 'pass'>('all');
  const [expandedRules, setExpandedRules] = useState<Record<string, boolean>>({});
  const [openMenu, setOpenMenu] = useState<'view' | 'analyse' | 'file' | 'add_zone' | null>(null);
  const [displayedScore, setDisplayedScore] = useState(validation.totalScore);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [checkedOnce, setCheckedOnce] = useState(false);
  const [rulesPanelOpen, setRulesPanelOpen] = useState(true);

  const headerMenuRef = useRef<HTMLDivElement>(null);
  const stripMenuRef = useRef<HTMLDivElement>(null);
  const importFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      const inHeader = headerMenuRef.current?.contains(t);
      const inStrip = stripMenuRef.current?.contains(t);
      if (!inHeader && !inStrip) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  // Advance Crew Day 24h clock whenever playing
  useEffect(() => {
    if (activeSimTool !== 'crew_day' || !crewDayPlaying || cinematicPhase !== 'idle') {
      return;
    }
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const cur = useHabiForgeStore.getState().crewDayHour;
      setCrewDayHour((cur + dt * 1.4) % 24);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [activeSimTool, crewDayPlaying, cinematicPhase, setCrewDayHour]);

  // Debounced autosave draft whenever layout changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveAutosaveDraft();
    }, 450);
    return () => window.clearTimeout(timer);
  }, [layout, saveAutosaveDraft]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (cinematicPhase !== 'idle') return;
      const mod = e.metaKey || e.ctrlKey;
      const lower = e.key.toLowerCase();

      // Ctrl+K / Cmd+K Command Palette works everywhere
      if (mod && !e.altKey && lower === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!useHabiForgeStore.getState().commandPaletteOpen);
        return;
      }

      if (useHabiForgeStore.getState().commandPaletteOpen) return;

      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      ) {
        return;
      }

      if (mod && !e.altKey) {
        if (lower === 'z' && !e.shiftKey) {
          e.preventDefault();
          undo();
          return;
        }
        if (lower === 'y' || (lower === 'z' && e.shiftKey)) {
          e.preventDefault();
          redo();
          return;
        }
        if (lower === 's') {
          e.preventDefault();
          setSaveName(`${layout.name} v${(layout.version || 1) + 1}`);
          setSaveDialogOpen(true);
          return;
        }
        if (!firstPersonMode) {
          if (lower === 'd') {
            e.preventDefault();
            duplicateZones();
            return;
          }
          if (lower === 'c') {
            e.preventDefault();
            copySelectedZones();
            return;
          }
          if (lower === 'v') {
            e.preventDefault();
            pasteClipboardZones();
            return;
          }
        }
      }

      if (firstPersonMode) return;

      if (e.key === '?' && !mod && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('habiforge:cancel2d'));
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (saveDialogOpen) {
          setSaveDialogOpen(false);
          return;
        }
        if (openMenu) {
          setOpenMenu(null);
          return;
        }
        setEditorTool('select');
        selectItem(null, null);
        return;
      }

      if (mod || e.altKey) return;

      if (e.key >= '1' && e.key <= '7') {
        const idx = Number(e.key) - 1;
        const zt = ZONE_SHORTCUT_ORDER[idx];
        if (zt) {
          e.preventDefault();
          addZone(zt);
        }
        return;
      }

      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        if (selectedZoneIds.length > 0 || (selectedKind === 'zone' && selectedId)) {
          e.preventDefault();
          const step = e.shiftKey ? 0.5 : 0.1;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dz = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          nudgeSelectedZones(dx, dz);
        }
        return;
      }

      if (lower === 'v') {
        e.preventDefault();
        setEditorTool('select');
        return;
      }
      if (lower === 'r') {
        e.preventDefault();
        rotateSelectedZones();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteZones();
        return;
      }
      if (lower === 'f') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('habiforge:fit2d'));
        setCameraPreset('reset');
        return;
      }
      if (lower === 'g') {
        e.preventDefault();
        toggleGrid();
        return;
      }
      if (lower === 'm') {
        e.preventDefault();
        toggleMeasurements();
        return;
      }
      if (lower === 'n') {
        e.preventDefault();
        toggleNoiseHeatmap();
        return;
      }
      if (lower === 'e') {
        e.preventDefault();
        toggleEmergencyMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cinematicPhase,
    firstPersonMode,
    layout.name,
    layout.version,
    undo,
    redo,
    duplicateZones,
    copySelectedZones,
    pasteClipboardZones,
    shortcutsOpen,
    saveDialogOpen,
    openMenu,
    selectItem,
    setEditorTool,
    setCommandPaletteOpen,
    addZone,
    selectedZoneIds.length,
    selectedKind,
    selectedId,
    nudgeSelectedZones,
    rotateSelectedZones,
    deleteZones,
    setCameraPreset,
    toggleGrid,
    toggleMeasurements,
    toggleNoiseHeatmap,
    toggleEmergencyMode,
  ]);

  useEffect(() => {
    if (!scoreAnimation || reduceMotion) {
      setDisplayedScore(validation.totalScore);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const duration = 600;
    const step = () => {
      const p = Math.min(1, (performance.now() - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayedScore(
        Math.round(scoreAnimation.from + (scoreAnimation.to - scoreAnimation.from) * eased)
      );
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [scoreAnimation, validation.totalScore, reduceMotion]);

  const selectedZone =
    selectedKind === 'zone' ? layout.zones.find((z) => z.id === selectedId) : undefined;
  const selectedModule =
    selectedKind === 'module' ? layout.modules.find((m) => m.id === selectedId) : undefined;
  const selectedHatch =
    selectedKind === 'hatch' ? layout.hatches.find((h) => h.id === selectedId) : undefined;
  const hasZoneSelection = selectedZoneIds.length > 0 || Boolean(selectedZone);

  const groupedIssues = useMemo(() => {
    const filtered = validation.issues.filter((i) =>
      issueFilter === 'all' ? true : i.severity === issueFilter
    );
    const map = new Map<string, RuleGroup>();
    for (const item of filtered) {
      const key = `${item.severity}::${item.ruleName}`;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(key, {
          ruleName: item.ruleName,
          severity: item.severity,
          category: item.category,
          source: item.source || 'team default',
          items: [item],
        });
      }
    }
    const rank: Record<IssueSeverity, number> = { critical: 0, warning: 1, pass: 2 };
    return Array.from(map.values()).sort((a, b) => rank[a.severity] - rank[b.severity]);
  }, [validation.issues, issueFilter]);

  const toggleRuleGroup = (ruleKey: string) => {
    setExpandedRules((prev) => ({ ...prev, [ruleKey]: !prev[ruleKey] }));
  };

  const handleIssueClick = (affectedIds: string[]) => {
    const z = layout.zones.find((item) => affectedIds.includes(item.id));
    if (z) {
      focusPosition(z.position, [z.id]);
      return;
    }
    const m = layout.modules.find((item) => affectedIds.includes(item.id));
    if (m) {
      focusPosition(m.position, [m.id]);
      return;
    }
    const h = layout.hatches.find((item) => affectedIds.includes(item.id));
    if (h) {
      focusPosition(h.position, [h.id]);
    }
  };

  const handleFixProblem = (issue: ValidationIssue) => {
    const lower = issue.ruleName.toLowerCase();
    if (
      lower.includes('exit') ||
      lower.includes('disconnected') ||
      lower.includes('hatch') ||
      lower.includes('egress')
    ) {
      setActiveSimTool('break_test');
    } else {
      runOptimizer();
    }
  };

  const handleOpenCheck = () => {
    setCheckedOnce(true);
    setIssueFilter(
      validation.criticalCount > 0 ? 'critical' : validation.warningCount > 0 ? 'warning' : 'all'
    );
    setIssuesOpen(true);
    // Auto-expand the first critical/warning rule so measured/limit/source/fix are immediately visible
    const firstProblem =
      validation.issues.find((i) => i.severity === 'critical') ||
      validation.issues.find((i) => i.severity === 'warning');
    if (firstProblem) {
      const k = `${firstProblem.severity}::${firstProblem.ruleName}`;
      setExpandedRules((prev) => ({ ...prev, [k]: true }));
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify({ layout, validation }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${layout.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setOpenMenu(null);
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = importLayoutJson(text);
      if (!res.ok && res.error) {
        useHabiForgeStore.setState({ toastMessage: `Import failed: ${res.error}` });
      }
    };
    reader.readAsText(file);
  };

  const handleQuickSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveCurrentLayout(saveName || `${layout.name} (v${(layout.version || 1) + 1})`);
    setSaveDialogOpen(false);
    setSaveName('');
  };

  const handleDimensionChange = (zone: HabitatZone, axisIdx: 0 | 1 | 2, val: number) => {
    if (!Number.isFinite(val)) return;
    const nextDims: [number, number, number] = [...zone.dimensions] as [number, number, number];
    nextDims[axisIdx] = Math.max(0.5, Math.min(8, Number(val.toFixed(2))));
    updateZone(zone.id, { dimensions: nextDims });
  };

  const handlePositionChange = (zone: HabitatZone, axisIdx: 0 | 1 | 2, val: number) => {
    if (!Number.isFinite(val)) return;
    const nextPos: [number, number, number] = [...zone.position] as [number, number, number];
    nextPos[axisIdx] = Number(val.toFixed(2));
    updateZone(zone.id, { position: nextPos });
  };

  const cycleViewMode = () => {
    const next = viewMode === '2d' ? 'split' : viewMode === 'split' ? '3d' : '2d';
    setViewMode(next);
  };

  const viewModeLabel =
    viewMode === '2d' ? '2D Focus' : viewMode === '3d' ? '3D Focus' : 'Split View';

  const autosavedLabel = useMemo(() => {
    if (!lastAutosavedAt) return null;
    try {
      const d = new Date(lastAutosavedAt);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return null;
    }
  }, [lastAutosavedAt]);

  // First-time workflow guidance state
  const workflowStepStatus = useMemo(() => {
    const hasMission = Boolean(layout.mission.crewSize > 0);
    const hasZones = layout.zones.length >= 6;
    const isChecked = checkedOnce || issuesOpen;
    const isClean = validation.criticalCount === 0 && validation.warningCount <= 1;
    const canCompare = savedLayouts.length >= 2;
    const nextKey = !hasZones
      ? 'zones'
      : !isChecked
      ? 'check'
      : !isClean
      ? 'fix'
      : 'compare';
    return { hasMission, hasZones, isChecked, isClean, canCompare, nextKey };
  }, [
    layout.mission.crewSize,
    layout.zones.length,
    checkedOnce,
    issuesOpen,
    validation.criticalCount,
    validation.warningCount,
    savedLayouts.length,
  ]);

  const isCinematic = cinematicPhase !== 'idle';

  return (
    <div className="h-screen w-full flex flex-col bg-[var(--bg)] text-[var(--text)] overflow-hidden">
      <input
        ref={importFileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportFileChange}
        className="hidden"
      />

      {/* 42px Top Bar: brand, tabs, 3 clean menus (View / Analyse / File), Ctrl+K search */}
      {!isCinematic && (
        <header
          ref={headerMenuRef}
          className="no-print h-[42px] px-3 bg-[var(--panel)] border-b border-[var(--line)] flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={() => setScreen('landing')}
              className="text-[15px] font-semibold tracking-tight text-[var(--text)] hover:text-[var(--accent)] transition-colors whitespace-nowrap shrink-0"
            >
              HabiForge
            </button>

            <nav className="flex items-center gap-3.5 min-w-0">
              {EDITOR_NAV_TABS.map((tab) => {
                const isActive = tab.id === 'editor';
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setScreen(tab.id)}
                    className={`h-[42px] flex items-center border-b-2 text-[12px] transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'border-[var(--accent)] text-[var(--text)] font-medium'
                        : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {autosavedLabel && (
              <span
                title={layout.name}
                className="hidden xl:inline text-[11px] font-mono tabular-nums text-[var(--muted)] whitespace-nowrap"
              >
                Saved {autosavedLabel}
              </span>
            )}

            {/* Ctrl+K Search trigger */}
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              title="Search any action (Ctrl+K / Cmd+K)"
              className="inline-flex items-center gap-2 px-2.5 py-1 h-7 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--muted)] text-[12px] text-[var(--muted)] hover:text-[var(--text)] whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search</span>
              <span className="font-mono text-[10px] border border-[var(--line)] px-1 rounded-[2px]">
                Ctrl+K
              </span>
            </button>

            {/* 1. VIEW MENU */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
                title="Camera presets, cutaway, enter habitat, grid, labels, measurements, explode, motion"
                className={`inline-flex items-center gap-1 px-2.5 h-7 rounded-[3px] border text-[12px] transition-colors whitespace-nowrap ${
                  openMenu === 'view'
                    ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]'
                }`}
              >
                <span>View</span>
                <ChevronDown className="w-3 h-3 text-[var(--muted)]" />
              </button>

              {openMenu === 'view' && (
                <div className="absolute right-0 mt-1.5 w-60 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] py-1 z-40 max-h-[80vh] overflow-y-auto">
                  <div className="px-3 py-1 text-[11px] text-[var(--muted)]">Camera Views</div>
                  {(
                    [
                      { id: 'perspective', label: 'Perspective' },
                      { id: 'front', label: 'Front View' },
                      { id: 'side', label: 'Side View' },
                      { id: 'orthographic', label: 'Orthographic' },
                      { id: 'top', label: 'Top View' },
                      { id: 'reset', label: 'Reset & Fit Camera (F)' },
                    ] as const
                  ).map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => {
                        if (cam.id === 'reset') {
                          window.dispatchEvent(new CustomEvent('habiforge:fit2d'));
                        }
                        setCameraPreset(cam.id);
                        setOpenMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                    >
                      <span>{cam.label}</span>
                      {cameraPreset === cam.id && cam.id !== 'reset' && (
                        <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                      )}
                    </button>
                  ))}

                  <div className="px-3 py-1.5 flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-[var(--muted)]">Camera FOV</span>
                    <div className="flex items-center gap-1">
                      {[60, 70, 80].map((fov) => (
                        <button
                          key={fov}
                          type="button"
                          onClick={() => setCameraFov(fov)}
                          className={`px-1.5 py-0.5 rounded-[3px] font-mono tabular-nums text-[11px] border ${
                            cameraFov === fov
                              ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                              : 'bg-transparent border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {fov}°
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="my-1 border-t border-[var(--line)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      if (firstPersonMode) startCinematicExit();
                      else startCinematicEnter();
                    }}
                    className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--accent)] hover:bg-[var(--bg)] flex items-center justify-between"
                  >
                    <span>{firstPersonMode ? 'Exit Habitat' : 'Enter Habitat (Inside View)'}</span>
                  </button>

                  <div className="my-1 border-t border-[var(--line)]" />
                  <div className="px-3 py-1 text-[11px] text-[var(--muted)]">Display &amp; Panels</div>
                  {[
                    { label: 'Cutaway hull', active: cutawayView, onClick: toggleCutawayView },
                    { label: 'Grid', shortcut: 'G', active: showGrid, onClick: toggleGrid },
                    { label: 'Labels', active: showLabels, onClick: toggleLabels },
                    {
                      label: 'Measurements',
                      shortcut: 'M',
                      active: showMeasurements,
                      onClick: toggleMeasurements,
                    },
                    { label: 'Explode view', active: explodedView, onClick: toggleExplodedView },
                    { label: 'Reduce motion', active: reduceMotion, onClick: toggleReduceMotion },
                    { label: '1.7 m Astronaut', active: showAstronaut, onClick: toggleAstronaut },
                    { label: 'Snap 0.25 m', active: snapEnabled, onClick: toggleSnap },
                    { label: 'Zones panel', active: leftOpen, onClick: () => setLeftOpen((v) => !v) },
                    {
                      label: 'Inspector panel',
                      active: rightOpen,
                      onClick: () => setRightOpen((v) => !v),
                    },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={item.onClick}
                      className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                    >
                      <span>{item.label}</span>
                      <span className="flex items-center gap-1.5">
                        {item.shortcut && (
                          <span className="text-[10px] font-mono text-[var(--muted)]">
                            {item.shortcut}
                          </span>
                        )}
                        {item.active && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                      </span>
                    </button>
                  ))}

                  <div className="my-1 border-t border-[var(--line)]" />
                  <div className="px-3 py-1 text-[11px] text-[var(--muted)]">Starter Templates</div>
                  {STARTER_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        applyStarterTemplate(tpl.id);
                        setOpenMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] truncate"
                    >
                      {tpl.name}
                    </button>
                  ))}

                  <div className="my-1 border-t border-[var(--line)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setShortcutsOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--text)] flex items-center justify-between"
                  >
                    <span>Keyboard shortcuts</span>
                    <span className="font-mono text-[11px]">?</span>
                  </button>
                </div>
              )}
            </div>

            {/* 2. ANALYSE MENU */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu(openMenu === 'analyse' ? null : 'analyse')}
                title="Noise map, exit routes, mission stress test, crew day, emergency drill, clearance check"
                className={`inline-flex items-center gap-1 px-2.5 h-7 rounded-[3px] border text-[12px] transition-colors whitespace-nowrap ${
                  openMenu === 'analyse' ||
                  noiseHeatmap ||
                  emergencyMode ||
                  (activeSimTool && activeSimTool !== 'break_test')
                    ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]'
                }`}
              >
                <span>Analyse</span>
                <ChevronDown className="w-3 h-3 text-[var(--muted)]" />
              </button>

              {openMenu === 'analyse' && (
                <div className="absolute right-0 mt-1.5 w-60 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] py-1 z-40">
                  <div className="px-3 py-1 text-[11px] text-[var(--muted)]">
                    Overlays &amp; Simulations (One active at a time)
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      toggleNoiseHeatmap();
                      setOpenMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                  >
                    <span>Noise map</span>
                    <span className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono text-[var(--muted)]">N</span>
                      {noiseHeatmap && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleEmergencyMode();
                      setOpenMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                  >
                    <span>Exit routes</span>
                    <span className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono text-[var(--muted)]">E</span>
                      {emergencyMode && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                    </span>
                  </button>
                  <div className="my-1 border-t border-[var(--line)]" />
                  {(
                    [
                      { id: 'stress_test', label: 'Mission stress test' },
                      { id: 'crew_day', label: 'Crew day simulation' },
                      { id: 'emergency_drill', label: 'Emergency drill' },
                      { id: 'body_clearance', label: 'Clearance check' },
                    ] as const
                  ).map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        setActiveSimTool(activeSimTool === tool.id ? null : tool.id);
                        setOpenMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                    >
                      <span>{tool.label}</span>
                      {activeSimTool === tool.id && (
                        <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 3. FILE MENU */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
                title="Compare layouts, import JSON, export JSON, engineering report"
                className={`inline-flex items-center gap-1 px-2.5 h-7 rounded-[3px] border text-[12px] transition-colors whitespace-nowrap ${
                  openMenu === 'file'
                    ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]'
                }`}
              >
                <span>File</span>
                <ChevronDown className="w-3 h-3 text-[var(--muted)]" />
              </button>

              {openMenu === 'file' && (
                <div className="absolute right-0 mt-1.5 w-60 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] py-1 z-40">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setBlueprintModalOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--accent)] hover:bg-[var(--bg)] flex items-center justify-between"
                  >
                    <span>Import / Draw Blueprint...</span>
                    <FileUp className="w-3.5 h-3.5" />
                  </button>
                  <div className="my-1 border-t border-[var(--line)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setScreen('compare');
                    }}
                    className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)]"
                  >
                    Compare layouts
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      importFileInputRef.current?.click();
                    }}
                    className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)]"
                  >
                    Import JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)]"
                  >
                    Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setScreen('report');
                    }}
                    className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)]"
                  >
                    Engineering report
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
      )}

      {/* First-Time Workflow Strip: Set mission -> Place zones -> Check -> Fix -> Compare */}
      {!isCinematic && !workflowGuideDismissed && (
        <div className="no-print h-[28px] px-3 bg-[var(--bg)] border-b border-[var(--line)] flex items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
            <span className="text-[var(--muted)] mr-1 whitespace-nowrap">Next step:</span>
            {[
              {
                key: 'mission',
                label: '1. Set mission',
                done: workflowStepStatus.hasMission,
                active: false,
                onClick: () => setScreen('mission'),
              },
              {
                key: 'zones',
                label: '2. Place zones',
                done: workflowStepStatus.hasZones,
                active: workflowStepStatus.nextKey === 'zones',
                onClick: () => setOpenMenu('add_zone'),
              },
              {
                key: 'check',
                label: '3. Check',
                done: workflowStepStatus.isChecked,
                active: workflowStepStatus.nextKey === 'check',
                onClick: handleOpenCheck,
              },
              {
                key: 'fix',
                label: '4. Fix',
                done: workflowStepStatus.isClean,
                active: workflowStepStatus.nextKey === 'fix',
                onClick: () => {
                  if (validation.criticalCount > 0 || validation.warningCount > 0) {
                    runOptimizer();
                  } else {
                    setActiveSimTool('break_test');
                  }
                },
              },
              {
                key: 'compare',
                label: '5. Compare',
                done: workflowStepStatus.canCompare,
                active: workflowStepStatus.nextKey === 'compare',
                onClick: () => setScreen('compare'),
              },
            ].map((step, i) => (
              <React.Fragment key={step.key}>
                {i > 0 && <span className="text-[var(--muted)]">→</span>}
                <button
                  type="button"
                  onClick={step.onClick}
                  className={`px-1.5 py-0.5 rounded-[2px] whitespace-nowrap transition-colors ${
                    step.active
                      ? 'text-[var(--accent)] font-semibold bg-[var(--panel)] border border-[var(--accent)]'
                      : step.done
                      ? 'text-[var(--text)] hover:text-[var(--accent)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {step.label}
                </button>
              </React.Fragment>
            ))}
          </div>
          <button
            type="button"
            onClick={dismissWorkflowGuide}
            title="Dismiss workflow guide"
            className="p-0.5 text-[var(--muted)] hover:text-[var(--text)] shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Main 3-Pane CAD Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar (204px): Zone Drag/Add List */}
        {!isCinematic && leftOpen && (
          <aside className="w-[204px] bg-[var(--panel)] border-r border-[var(--line)] flex flex-col overflow-y-auto overflow-x-hidden shrink-0">
            <div className="px-3 py-2 border-b border-[var(--line)] flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[var(--text)]">Zones Palette</span>
              <span className="text-[11px] font-mono text-[var(--muted)]">Drag / 1–7</span>
            </div>

            <div className="divide-y divide-[var(--line)]">
              {ALL_ZONE_TYPES.map((zt) => {
                const meta = ZONE_META[zt];
                const hidden = hiddenZoneTypes[zt];
                const keyIdx = ZONE_SHORTCUT_ORDER.indexOf(zt);
                const keyHint = keyIdx >= 0 ? keyIdx + 1 : null;
                return (
                  <div
                    key={zt}
                    draggable
                    onDragStart={(e) => {
                      setDragPaletteZoneType(zt);
                      e.dataTransfer.setData('text/plain', zt);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    onDragEnd={() => setDragPaletteZoneType(null)}
                    title={`Drag onto 2D plan or click to add ${meta.label} (Shortcut: ${keyHint})`}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-1 cursor-grab active:cursor-grabbing hover:bg-[var(--bg)]/60 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => addZone(zt)}
                      className="flex items-center gap-2 text-left flex-1 min-w-0 hover:text-[var(--accent)] text-[var(--text)] transition-colors"
                    >
                      <span
                        className="w-2 h-2 rounded-[2px] shrink-0"
                        style={{ backgroundColor: meta.color }}
                      />
                      <span className="text-[12px] truncate">{meta.shortLabel}</span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {keyHint && (
                        <span className="text-[10px] font-mono tabular-nums text-[var(--muted)] border border-[var(--line)] px-1 rounded-[2px]">
                          {keyHint}
                        </span>
                      )}
                      <span className="text-[10px] font-mono tabular-nums text-[var(--muted)]">
                        {meta.ncLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleZoneVisibility(zt)}
                        title={hidden ? `Show ${meta.shortLabel}` : `Hide ${meta.shortLabel}`}
                        className="p-1 rounded-[3px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--bg)]"
                      >
                        {hidden ? (
                          <EyeOff className="w-3 h-3 opacity-50" />
                        ) : (
                          <Eye className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[var(--muted)]">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-[2px] shrink-0"
                    style={{ backgroundColor: EXIT_HATCH_COLOR }}
                  />
                  <span className="text-[12px] truncate">EVA Exits</span>
                </div>
                <span className="text-[11px] shrink-0">Egress</span>
              </div>
            </div>

            <div className="px-2.5 py-2 border-b border-[var(--line)] space-y-1.5">
              <button
                type="button"
                onClick={() => setCustomZoneModalOpen(true)}
                className="w-full px-2.5 py-1.5 rounded-[3px] bg-[var(--bg)] border border-[var(--accent)] text-[var(--accent)] hover:opacity-90 text-[11px] font-semibold flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>+ Custom Zone (Any Name)</span>
              </button>
              <button
                type="button"
                onClick={() => setBlueprintModalOpen(true)}
                className="w-full px-2.5 py-1.5 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--muted)] text-[var(--text)] text-[11px] font-medium flex items-center justify-center gap-1.5"
              >
                <FileUp className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Import / Draw Blueprint</span>
              </button>
            </div>

            <div className="mt-auto p-3 border-t border-[var(--line)] text-[11px] text-[var(--muted)] leading-relaxed">
              Click or drag onto the 2D plan. Press{' '}
              <span className="font-mono text-[var(--text)]">Ctrl+K</span> to search actions.
            </div>
          </aside>
        )}

        {/* Center Viewport + Strictly 8-Button Primary Bar + Context Actions + Rule Explainer */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
          <div className="flex-1 min-h-0 relative flex">
            {isCinematic || firstPersonMode ? (
              <Habitat3DViewport />
            ) : viewMode === 'split' ? (
              <div className="w-full h-full flex divide-x divide-[var(--line)] min-w-0 min-h-0">
                <div className="flex-[1.25] min-w-0 min-h-0 relative">
                  <Habitat2DPlan />
                </div>
                <div className="flex-1 min-w-0 min-h-0 relative">
                  <Habitat3DViewport />
                </div>
              </div>
            ) : viewMode === '2d' ? (
              <div className="w-full h-full relative min-w-0 min-h-0">
                <Habitat2DPlan />
                {/* Live Docked 3D Preview (never completely hidden) */}
                <div className="absolute bottom-10 right-2.5 z-10 w-[264px] h-[168px] rounded-[3px] border border-[var(--line)] bg-[var(--bg)] shadow-xl flex flex-col overflow-hidden">
                  <div className="h-6 px-2 bg-[var(--panel)] border-b border-[var(--line)] flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-[var(--text)]">3D Live Preview</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewMode('split')}
                        className="px-1.5 py-0.5 rounded-[2px] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        Split
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('3d')}
                        title="Expand to 3D Focus"
                        className="p-0.5 rounded-[2px] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        <Maximize2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 min-h-0 relative">
                    <Habitat3DViewport compact />
                  </div>
                </div>
              </div>
            ) : (
              <div className="w-full h-full relative min-w-0 min-h-0">
                <Habitat3DViewport />
                {/* Live Docked 2D Floor Plan Preview (never completely hidden) */}
                <div className="absolute bottom-3 right-3 z-10 w-[264px] h-[168px] rounded-[3px] border border-[var(--line)] bg-[#0C0E11] shadow-xl flex flex-col overflow-hidden">
                  <div className="h-6 px-2 bg-[var(--panel)] border-b border-[var(--line)] flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-[var(--text)]">2D Floor Plan</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewMode('split')}
                        className="px-1.5 py-0.5 rounded-[2px] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        Split
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('2d')}
                        title="Expand to 2D Focus"
                        className="p-0.5 rounded-[2px] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        <Maximize2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 min-h-0 relative">
                    <Habitat2DPlan compact />
                  </div>
                </div>
              </div>
            )}

            {/* Floating Primary Bar (Always visible, ONLY 8 buttons) + Context Strip + Single Overlay Stop Bar */}
            {!firstPersonMode && !isCinematic && (
              <div
                ref={stripMenuRef}
                className="pointer-events-none absolute top-2 left-2 z-20 flex flex-col items-start gap-1.5 max-w-[calc(100%-356px)]"
              >
                {/* ALWAYS VISIBLE 8 BUTTONS */}
                <div className="pointer-events-auto bg-[var(--panel)] border border-[var(--line)] rounded-[3px] p-1 flex flex-wrap items-center gap-1">
                  {/* 1. Select */}
                  <button
                    type="button"
                    onClick={() => setEditorTool('select')}
                    title="Select tool — click or box-select zones (V)"
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] text-[12px] transition-colors whitespace-nowrap ${
                      editorTool === 'select'
                        ? 'bg-[var(--bg)] text-[var(--accent)] border border-[var(--line)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)] border border-transparent'
                    }`}
                  >
                    <MousePointer2 className="w-3.5 h-3.5" />
                    <span>Select</span>
                  </button>

                  {/* 2. Add zone */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenMenu(openMenu === 'add_zone' ? null : 'add_zone')
                      }
                      title="Add a habitat zone (1–7) or module"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] text-[12px] transition-colors whitespace-nowrap ${
                        openMenu === 'add_zone'
                          ? 'bg-[var(--bg)] text-[var(--accent)] border border-[var(--line)]'
                          : 'text-[var(--text)] hover:bg-[var(--bg)] border border-transparent'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add zone</span>
                    </button>

                    {openMenu === 'add_zone' && (
                      <div className="absolute left-0 mt-1.5 w-60 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] py-1 z-40 max-h-[75vh] overflow-y-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setCustomZoneModalOpen(true);
                          }}
                          className="w-full px-3 py-1.5 text-left text-[12px] font-semibold text-[var(--accent)] hover:bg-[var(--bg)] flex items-center justify-between"
                        >
                          <span>+ Custom Zone (Any Name)...</span>
                          <Sparkles className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setBlueprintModalOpen(true);
                          }}
                          className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                        >
                          <span>Import / Draw Blueprint...</span>
                          <FileUp className="w-3.5 h-3.5 text-[var(--muted)]" />
                        </button>
                        <div className="my-1 border-t border-[var(--line)]" />
                        <div className="px-3 py-1 text-[11px] text-[var(--muted)]">
                          CAD Tools (2D / 3D Sync)
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (viewMode === '3d') setViewMode('split');
                            setEditorTool('draw_module');
                            setOpenMenu(null);
                          }}
                          className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                        >
                          <span>Draw Module in 2D CAD</span>
                          <Plus className="w-3 h-3 text-[var(--muted)]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditorTool('connect');
                            setOpenMenu(null);
                          }}
                          className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                        >
                          <span>Connect Two Modules</span>
                          <Link2 className="w-3 h-3 text-[var(--muted)]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (viewMode === '3d') setViewMode('split');
                            setEditorTool('measure');
                            setOpenMenu(null);
                          }}
                          className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                        >
                          <span>Measure CAD Distance</span>
                          <Ruler className="w-3 h-3 text-[var(--muted)]" />
                        </button>
                        <div className="my-1 border-t border-[var(--line)]" />
                        <div className="px-3 py-1 text-[11px] text-[var(--muted)]">
                          Place Functional Zone
                        </div>
                        {ALL_ZONE_TYPES.map((zt) => {
                          const meta = ZONE_META[zt];
                          const idx = ZONE_SHORTCUT_ORDER.indexOf(zt);
                          return (
                            <button
                              key={`pop-${zt}`}
                              type="button"
                              onClick={() => {
                                addZone(zt);
                                setOpenMenu(null);
                              }}
                              className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                            >
                              <span className="flex items-center gap-2">
                                <span
                                  className="w-2 h-2 rounded-[2px]"
                                  style={{ backgroundColor: meta.color }}
                                />
                                <span>{meta.shortLabel}</span>
                              </span>
                              <span className="font-mono text-[10px] text-[var(--muted)]">
                                {idx + 1}
                              </span>
                            </button>
                          );
                        })}
                        <div className="my-1 border-t border-[var(--line)]" />
                        <div className="px-3 py-1 text-[11px] text-[var(--muted)]">
                          Add Pressurized Module
                        </div>
                        {(
                          [
                            { shape: 'cylinder', label: 'Cylinder Module' },
                            { shape: 'node', label: 'Hub Node' },
                            { shape: 'docking_port', label: 'Dock Exit' },
                            { shape: 'life_support', label: 'ECLSS Unit' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.shape}
                            type="button"
                            onClick={() => {
                              addModule(m.shape);
                              setOpenMenu(null);
                            }}
                            className="w-full px-3 py-1.5 text-left text-[12px] text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
                          >
                            <span>{m.label}</span>
                            <Plus className="w-3 h-3 text-[var(--muted)]" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 3. Undo */}
                  <button
                    type="button"
                    onClick={undo}
                    disabled={history.length === 0}
                    title="Undo last edit (Ctrl+Z)"
                    className="p-1.5 rounded-[3px] text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-35 transition-colors"
                    aria-label="Undo"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>

                  {/* 4. Redo */}
                  <button
                    type="button"
                    onClick={redo}
                    disabled={future.length === 0}
                    title="Redo edit (Ctrl+Y)"
                    className="p-1.5 rounded-[3px] text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-35 transition-colors"
                    aria-label="Redo"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>

                  {/* 5. 2D/3D */}
                  <button
                    type="button"
                    onClick={cycleViewMode}
                    title="Switch viewport layout: 2D Plan / Split 2D+3D / 3D View"
                    className="px-2 py-1 rounded-[3px] text-[12px] font-mono bg-[var(--bg)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)] transition-colors whitespace-nowrap"
                  >
                    {viewModeLabel}
                  </button>

                  {/* 6. Check */}
                  <button
                    type="button"
                    onClick={() => {
                      if (issuesOpen) setIssuesOpen(false);
                      else handleOpenCheck();
                    }}
                    title="Check design rules & view source/limit explanations"
                    className={`px-2 py-1 rounded-[3px] text-[12px] border transition-colors whitespace-nowrap ${
                      issuesOpen
                        ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                        : validation.criticalCount > 0
                        ? 'bg-[var(--bg)] border-[var(--danger)] text-[var(--danger)]'
                        : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]'
                    }`}
                  >
                    Check
                  </button>

                  {/* 7. Break test */}
                  <button
                    type="button"
                    onClick={() =>
                      setActiveSimTool(activeSimTool === 'break_test' ? null : 'break_test')
                    }
                    title="Break test — block any hatch, test all hatches, and preview geometry-safe fixes"
                    className={`px-2 py-1 rounded-[3px] text-[12px] border transition-colors whitespace-nowrap ${
                      activeSimTool === 'break_test'
                        ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)] font-medium'
                        : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--accent)]'
                    }`}
                  >
                    Break test
                  </button>

                  {/* 8. Save */}
                  <button
                    type="button"
                    onClick={() => {
                      setSaveName(`${layout.name} v${(layout.version || 1) + 1}`);
                      setSaveDialogOpen(true);
                    }}
                    title="Save named layout snapshot (Ctrl+S)"
                    className="px-2.5 py-1 rounded-[3px] bg-[var(--accent)] text-[var(--bg)] text-[12px] font-semibold hover:opacity-90 transition-opacity whitespace-nowrap"
                  >
                    Save
                  </button>
                </div>

                {/* Contextual Selection Bar (ONLY visible when something is selected) */}
                {hasZoneSelection && (
                  <div className="pointer-events-auto bg-[var(--panel)] border border-[var(--line)] rounded-[3px] p-1 flex flex-wrap items-center gap-1 text-[11px]">
                    <span className="px-1.5 text-[var(--muted)] font-mono">
                      {selectedZoneIds.length > 1
                        ? `${selectedZoneIds.length} zones`
                        : selectedZone?.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditorTool(editorTool === 'move' ? 'select' : 'move')}
                      title="Move selected zone (drag or Arrow keys)"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border transition-colors ${
                        editorTool === 'move'
                          ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                          : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]'
                      }`}
                    >
                      <Move className="w-3 h-3" />
                      <span>Move</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateSelectedZones()}
                      title="Rotate selected zone 90° (R)"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)] transition-colors"
                    >
                      <RotateCw className="w-3 h-3" />
                      <span>Rotate</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateZones()}
                      title="Duplicate selected zone (Ctrl+D)"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)] transition-colors"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteZones()}
                      title="Delete selected zone (Del)"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[var(--danger)] hover:border-[var(--danger)] transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                )}

                {selectedModule && !hasZoneSelection && (
                  <div className="pointer-events-auto bg-[var(--panel)] border border-[var(--line)] rounded-[3px] p-1 flex flex-wrap items-center gap-1 text-[11px]">
                    <span className="px-1.5 text-[var(--muted)] font-mono truncate max-w-[140px]">
                      {selectedModule.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditorTool(editorTool === 'move' ? 'select' : 'move')}
                      title="Drag selected module in 2D or 3D"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border transition-colors ${
                        editorTool === 'move'
                          ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                          : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]'
                      }`}
                    >
                      <Move className="w-3 h-3" />
                      <span>Move</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateModule(selectedModule.id, {
                          rotation: [
                            0,
                            Number(
                              (((selectedModule.rotation[1] || 0) + Math.PI / 2) %
                                (Math.PI * 2)
                              ).toFixed(3)
                            ),
                            0,
                          ],
                        })
                      }
                      title="Rotate selected module 90°"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)] transition-colors"
                    >
                      <RotateCw className="w-3 h-3" />
                      <span>Rotate</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorTool(editorTool === 'connect' ? 'select' : 'connect')}
                      title="Click another module to create a connecting hatch"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border transition-colors ${
                        editorTool === 'connect'
                          ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                          : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]'
                      }`}
                    >
                      <Link2 className="w-3 h-3" />
                      <span>Connect</span>
                    </button>
                    <button
                      type="button"
                      disabled={layout.modules.length <= 1}
                      onClick={() => deleteModule(selectedModule.id)}
                      title="Delete selected module"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[var(--danger)] hover:border-[var(--danger)] disabled:opacity-40 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                )}

                {selectedHatch && !hasZoneSelection && !selectedModule && (
                  <div className="pointer-events-auto bg-[var(--panel)] border border-[var(--line)] rounded-[3px] p-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-1.5 text-[var(--muted)] truncate max-w-[140px]">
                      {selectedHatch.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleHatchBlocked(selectedHatch.id)}
                      title="Block or unblock selected hatch"
                      className="px-2 py-1 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--accent)]"
                    >
                      {selectedHatch.blocked ? 'Unblock hatch' : 'Block hatch'}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleHatchExit(selectedHatch.id)}
                      title="Toggle EVA Exit designation"
                      className="px-2 py-1 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]"
                    >
                      {selectedHatch.isExit ? 'Set Internal' : 'Mark as Exit'}
                    </button>
                  </div>
                )}

                {/* Single-Active Overlay / Simulation Legend + Stop Button */}
                {(activeSimTool || noiseHeatmap || emergencyMode) &&
                  (() => {
                    let title = '';
                    let swatches: { color: string; label: string }[] = [];

                    if (activeSimTool === 'break_test') {
                      title = 'Break Test';
                      swatches = [
                        { color: '#D0675A', label: 'Blocked / Cut-off zone' },
                        { color: '#8A9A6B', label: 'Escape path & exit' },
                        { color: '#48A878', label: 'Preview fix' },
                      ];
                    } else if (activeSimTool === 'crew_day') {
                      const hh = String(Math.floor(crewDayHour)).padStart(2, '0');
                      const mm = String(Math.floor((crewDayHour % 1) * 60)).padStart(2, '0');
                      title = `Crew Day · ${hh}:${mm} UTC`;
                      swatches = [
                        { color: '#C8B88A', label: 'Active Crew' },
                        { color: '#8A7E5A', label: 'Sleeping Crew' },
                      ];
                    } else if (activeSimTool === 'emergency_drill') {
                      title = 'Emergency Drill';
                      swatches = [
                        { color: '#D0675A', label: 'Isolated / Sealed' },
                        { color: '#8A9A6B', label: 'Escape Route' },
                      ];
                    } else if (activeSimTool === 'stress_test') {
                      title = 'Mission Stress Test';
                      swatches = [
                        { color: '#D0675A', label: 'Critical Rule Failure' },
                        { color: '#C99A4B', label: 'Warning' },
                      ];
                    } else if (activeSimTool === 'body_clearance') {
                      title = 'Clearance Check';
                      swatches = [
                        { color: '#C8B88A', label: 'Swept Route' },
                        { color: '#D0675A', label: 'Pinch Point' },
                      ];
                    } else if (noiseHeatmap) {
                      title = 'Noise Map';
                      swatches = [
                        { color: '#D0675A', label: 'Loud (NC-60)' },
                        { color: '#C99A4B', label: 'Moderate (NC-50)' },
                      ];
                    } else if (emergencyMode) {
                      title = 'Exit Routes';
                      swatches = [
                        { color: '#8A9A6B', label: 'Egress Route & Exit' },
                        { color: '#D0675A', label: 'Blocked Hatch' },
                      ];
                    }

                    return (
                      <div className="pointer-events-auto bg-[var(--panel)] border border-[var(--line)] rounded-[3px] px-2.5 py-1 flex flex-wrap items-center gap-2.5 text-[11px]">
                        <span className="font-semibold text-[var(--accent)] whitespace-nowrap">
                          {title}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {swatches.map((sw) => (
                            <span
                              key={sw.label}
                              className="inline-flex items-center gap-1.5 text-[var(--muted)] whitespace-nowrap"
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                                style={{ backgroundColor: sw.color }}
                              />
                              <span>{sw.label}</span>
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={stopAllSimulations}
                          title="Stop active overlay or simulation"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] border border-[var(--danger)] text-[var(--danger)] hover:bg-[var(--danger)] hover:text-[var(--bg)] font-semibold transition-colors whitespace-nowrap"
                        >
                          <Square className="w-2.5 h-2.5 fill-current" />
                          <span>Stop</span>
                        </button>
                      </div>
                    );
                  })()}
              </div>
            )}

            {/* Active Simulation Drawer */}
            {!firstPersonMode && !isCinematic && activeSimTool && !optimizerOpen && (
              <div className="absolute top-2 right-2 z-20 flex max-h-[calc(100%-16px)]">
                <SimulationChecksDrawer />
              </div>
            )}

            {/* Fix Issues Optimizer Drawer */}
            {!isCinematic && optimizerOpen && (
              <div className="absolute top-2 right-2 z-20 w-[290px] max-w-[calc(100%-16px)] bg-[var(--panel)] border border-[var(--line)] rounded-[3px] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[var(--line)] flex items-center justify-between">
                  <h3 className="text-[13px] font-semibold text-[var(--text)]">Fix issues</h3>
                  <button
                    type="button"
                    onClick={closeOptimizer}
                    title="Close"
                    className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="divide-y divide-[var(--line)] max-h-[58vh] overflow-y-auto">
                  {optimizationCandidates.length === 0 ? (
                    <div className="p-4 text-[12px] text-[var(--muted)]">
                      No higher-scoring valid swaps or moves found. Score:{' '}
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {validation.totalScore}/100
                      </span>
                    </div>
                  ) : (
                    optimizationCandidates.map((cand) => {
                      const isPreview = previewCandidateId === cand.id;
                      return (
                        <div
                          key={cand.id}
                          onMouseEnter={() => setPreviewCandidate(cand.id)}
                          onClick={() => setPreviewCandidate(cand.id)}
                          className={`p-3.5 cursor-pointer transition-colors ${
                            isPreview ? 'bg-[var(--bg)]' : 'hover:bg-[var(--bg)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[12px] font-medium text-[var(--text)]">
                              {cand.title}
                            </span>
                            <span className="text-[12px] font-mono tabular-nums text-[var(--accent)] shrink-0">
                              {cand.previousScore} → {cand.newScore}
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--muted)] mt-1.5 leading-relaxed">
                            {cand.reason}
                          </p>
                          <div className="mt-2 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                acceptOptimization(cand.id);
                              }}
                              className="flex-1 py-1.5 bg-[var(--accent)] text-[var(--bg)] font-semibold text-[11px] rounded-[3px] hover:opacity-90"
                            >
                              Apply Fix
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                closeOptimizer();
                              }}
                              className="px-3 py-1.5 bg-[var(--bg)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] text-[11px] rounded-[3px]"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Check & Rule Explainer Drawer */}
          {!isCinematic && (
            <div className="bg-[var(--panel)] border-t border-[var(--line)] shrink-0">
              <div className="h-8 px-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setIssuesOpen(!issuesOpen)}
                    className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text)] hover:text-[var(--accent)] whitespace-nowrap"
                  >
                    {issuesOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5" />
                    )}
                    <span>Rule Explainer</span>
                  </button>
                  <span className="text-[12px] text-[var(--muted)] whitespace-nowrap">
                    <span className="font-mono tabular-nums text-[var(--danger)]">
                      {validation.criticalCount}
                    </span>{' '}
                    critical ·{' '}
                    <span className="font-mono tabular-nums text-[var(--warning)]">
                      {validation.warningCount}
                    </span>{' '}
                    warning ·{' '}
                    <span className="font-mono tabular-nums text-[var(--text)]">
                      {validation.passedCount}
                    </span>{' '}
                    passed
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {(['all', 'critical', 'warning', 'pass'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => {
                        setIssueFilter(f);
                        setIssuesOpen(true);
                      }}
                      className={`px-2 py-0.5 text-[11px] rounded-[3px] capitalize whitespace-nowrap ${
                        issueFilter === f
                          ? 'bg-[var(--bg)] text-[var(--accent)] border border-[var(--line)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {f === 'pass' ? 'Passed' : f}
                    </button>
                  ))}
                </div>
              </div>

              {issuesOpen && (
                <div className="max-h-52 overflow-y-auto border-t border-[var(--line)]">
                  {groupedIssues.length === 0 ? (
                    <div className="px-4 py-4 text-[12px] text-[var(--muted)]">
                      No checks match the selected filter.
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-left text-[12px]">
                      <thead className="bg-[var(--bg)] border-b border-[var(--line)] text-[var(--muted)] sticky top-0">
                        <tr>
                          <th className="py-1.5 px-3 font-medium">Rule</th>
                          <th className="py-1.5 px-3 font-medium">Source</th>
                          <th className="py-1.5 px-3 font-medium w-24">Category</th>
                          <th className="py-1.5 px-3 font-medium text-right w-16">Count</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line)]">
                        {groupedIssues.map((group) => {
                          const groupKey = `${group.severity}::${group.ruleName}`;
                          const isExpanded = Boolean(expandedRules[groupKey]);
                          return (
                            <React.Fragment key={groupKey}>
                              <tr
                                onClick={() => toggleRuleGroup(groupKey)}
                                className="cursor-pointer hover:bg-[var(--bg)] transition-colors"
                              >
                                <td className="py-1.5 px-3">
                                  <div className="flex items-center gap-2 min-w-0">
                                    {isExpanded ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                                    )}
                                    {group.severity === 'critical' ? (
                                      <ShieldAlert className="w-3.5 h-3.5 text-[var(--danger)] shrink-0" />
                                    ) : group.severity === 'warning' ? (
                                      <AlertTriangle className="w-3.5 h-3.5 text-[var(--warning)] shrink-0" />
                                    ) : (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                                    )}
                                    <span className="font-medium text-[var(--text)] truncate">
                                      {group.ruleName}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-1.5 px-3 font-mono text-[11px] text-[var(--muted)] truncate max-w-[200px]">
                                  {group.source}
                                </td>
                                <td className="py-1.5 px-3 text-[var(--muted)] capitalize">
                                  {group.category}
                                </td>
                                <td className="py-1.5 px-3 text-right font-mono tabular-nums text-[var(--text)]">
                                  {group.items.length}
                                </td>
                              </tr>

                              {isExpanded && (
                                <tr>
                                  <td colSpan={4} className="p-0 bg-[var(--bg)]">
                                    <div className="divide-y divide-[var(--line)]">
                                      {group.items.map((issue) => (
                                        <div
                                          key={issue.id}
                                          className="pl-9 pr-3 py-2.5 hover:bg-[var(--panel)] transition-colors flex items-start justify-between gap-4"
                                        >
                                          <button
                                            type="button"
                                            onClick={() => handleIssueClick(issue.affectedIds)}
                                            className="min-w-0 flex-1 text-left space-y-1"
                                          >
                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono">
                                              <span className="text-[var(--text)]">
                                                Measured: {issue.measuredValue}
                                              </span>
                                              <span className="text-[var(--muted)]">
                                                Limit: {issue.limit}
                                              </span>
                                              <span className="text-[var(--accent)]">
                                                Source: {issue.source || 'team default'}
                                              </span>
                                            </div>
                                            <p className="text-[12px] text-[var(--text)] leading-snug">
                                              {issue.reason}
                                            </p>
                                            {issue.severity !== 'pass' && (
                                              <p className="text-[11px] text-[var(--muted)]">
                                                Suggested fix: {issue.suggestedFix}
                                              </p>
                                            )}
                                          </button>

                                          {issue.severity !== 'pass' && (
                                            <button
                                              type="button"
                                              onClick={() => handleFixProblem(issue)}
                                              title={`Fix ${issue.ruleName}`}
                                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[3px] bg-[var(--panel)] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--accent)] text-[11px] font-medium shrink-0"
                                            >
                                              <Wrench className="w-3 h-3" />
                                              <span>Fix</span>
                                            </button>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Sidebar (268px): Score + Problem Fixes + Properties */}
        {!isCinematic && rightOpen && (
          <aside className="w-[268px] bg-[var(--panel)] border-l border-[var(--line)] flex flex-col overflow-y-auto overflow-x-hidden shrink-0">
            {/* Score & Categories */}
            <div className="p-3.5 border-b border-[var(--line)] space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-[var(--muted)]">Layout Score</span>
                  {validation.cappedByCriticalSafety && (
                    <span className="text-[11px] text-[var(--danger)]">Capped at 50</span>
                  )}
                </div>
                <div className="flex items-baseline gap-1.5 mt-1.5">
                  <span
                    className={`text-[28px] leading-none font-mono font-semibold tabular-nums ${
                      validation.cappedByCriticalSafety
                        ? 'text-[var(--danger)]'
                        : validation.warningCount > 0 && displayedScore < 75
                        ? 'text-[var(--warning)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {displayedScore}
                  </span>
                  <span className="text-[12px] font-mono tabular-nums text-[var(--muted)]">
                    / 100
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                {(
                  [
                    { label: 'Safety', val: validation.categoryScores.safety, max: 35 },
                    {
                      label: 'Space Efficiency',
                      val: validation.categoryScores.spaceEfficiency,
                      max: 25,
                    },
                    { label: 'Crew Comfort', val: validation.categoryScores.crewComfort, max: 20 },
                    {
                      label: 'Accessibility',
                      val: validation.categoryScores.accessibility,
                      max: 10,
                    },
                    {
                      label: 'Functional Flow',
                      val: validation.categoryScores.functionalArrangement,
                      max: 10,
                    },
                  ] as const
                ).map((cat) => (
                  <div key={cat.label} className="space-y-0.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--text)]">{cat.label}</span>
                      <span className="font-mono tabular-nums text-[var(--muted)]">
                        {cat.val}/{cat.max}
                      </span>
                    </div>
                    <div className="h-1 bg-[var(--line)] rounded-[3px] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] transition-all duration-300"
                        style={{ width: `${(cat.val / cat.max) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--line)] text-[11px]">
                <span className="text-[var(--muted)]">NHV / Crew</span>
                <span className="font-mono tabular-nums text-[var(--text)]">
                  {validation.volumeStats.volumePerCrew.toFixed(1)} /{' '}
                  {validation.volumeStats.targetVolumePerCrew.toFixed(1)} m³
                </span>
              </div>

              {/* Contextual Problem Cards with "Fix" beside each problem */}
              {validation.issues.some((i) => i.severity !== 'pass') && (
                <div className="pt-2 border-t border-[var(--line)] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[var(--muted)]">Problems</span>
                    <button
                      type="button"
                      onClick={handleOpenCheck}
                      className="text-[11px] text-[var(--accent)] hover:underline"
                    >
                      View all ({validation.criticalCount + validation.warningCount})
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {validation.issues
                      .filter((i) => i.severity !== 'pass')
                      .slice(0, 3)
                      .map((issue) => (
                        <div
                          key={`sug-${issue.id}`}
                          className="p-2 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => handleIssueClick(issue.affectedIds)}
                              className="text-left min-w-0 flex-1 flex items-center gap-1.5 hover:text-[var(--accent)]"
                            >
                              {issue.severity === 'critical' ? (
                                <ShieldAlert className="w-3 h-3 text-[var(--danger)] shrink-0" />
                              ) : (
                                <AlertTriangle className="w-3 h-3 text-[var(--warning)] shrink-0" />
                              )}
                              <span className="text-[11px] font-medium text-[var(--text)] truncate">
                                {issue.ruleName}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFixProblem(issue)}
                              className="px-2 py-0.5 rounded-[2px] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--accent)] text-[10px] font-semibold shrink-0"
                            >
                              Fix
                            </button>
                          </div>
                          <div className="text-[10px] font-mono text-[var(--muted)] truncate">
                            {issue.measuredValue} (limit {issue.limit}) · {issue.source}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>

            {/* Properties Inspector */}
            <div className="p-3.5 flex-1 space-y-3">
              <div className="text-[13px] font-semibold text-[var(--text)]">Properties</div>

              {selectedZoneIds.length > 1 ? (
                (() => {
                  const selList = layout.zones.filter((z) => selectedZoneIds.includes(z.id));
                  const allLocked = selList.every((z) => Boolean(z.locked));
                  const totalVol = selList.reduce((acc, z) => acc + z.volume, 0);
                  return (
                    <div className="space-y-3 text-[12px]">
                      <div className="flex items-center justify-between pb-2 border-b border-[var(--line)]">
                        <span className="text-[12px] font-medium text-[var(--text)]">
                          {selList.length} zones selected
                        </span>
                        <span className="font-mono tabular-nums text-[var(--muted)]">
                          {totalVol.toFixed(1)} m³
                        </span>
                      </div>

                      <div className="space-y-1 max-h-32 overflow-y-auto">
                        {selList.map((z) => (
                          <div
                            key={z.id}
                            className="flex items-center justify-between py-1 px-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px]"
                          >
                            <span className="truncate text-[var(--text)]">{z.name}</span>
                            {z.locked && <Lock className="w-3 h-3 text-[var(--accent)] shrink-0" />}
                          </div>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleZonesLock()}
                        className="w-full py-1.5 px-2 bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--muted)] rounded-[3px] text-[var(--text)] inline-flex items-center justify-center gap-1.5"
                      >
                        {allLocked ? (
                          <Unlock className="w-3.5 h-3.5 text-[var(--accent)]" />
                        ) : (
                          <Lock className="w-3.5 h-3.5" />
                        )}
                        <span>{allLocked ? 'Unlock Selected' : 'Lock Selected'}</span>
                      </button>
                    </div>
                  );
                })()
              ) : selectedZone ? (
                <div className="space-y-3 text-[12px]">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--line)]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-[2px] shrink-0"
                        style={{
                          backgroundColor:
                            selectedZone.customColor || ZONE_META[selectedZone.type].color,
                        }}
                      />
                      <span className="text-[12px] font-medium text-[var(--text)] truncate">
                        {selectedZone.customLabel || selectedZone.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleZonesLock([selectedZone.id])}
                      title={selectedZone.locked ? 'Unlock Zone' : 'Lock Zone'}
                      className={`p-1 rounded-[3px] shrink-0 ${
                        selectedZone.locked
                          ? 'text-[var(--accent)] bg-[var(--bg)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {selectedZone.locked ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[var(--muted)] mb-1">Zone Name</label>
                    <input
                      type="text"
                      disabled={Boolean(selectedZone.locked)}
                      value={selectedZone.customLabel || selectedZone.name}
                      onChange={(e) =>
                        updateZone(selectedZone.id, {
                          name: e.target.value,
                          customLabel: e.target.value,
                        })
                      }
                      className="w-full px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)] disabled:opacity-50 focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] text-[var(--muted)]">Color Swatch</span>
                      {selectedZone.customColor && (
                        <button
                          type="button"
                          onClick={() => updateZone(selectedZone.id, { customColor: undefined })}
                          className="text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {[
                        '#5E97D1',
                        '#60A87A',
                        '#C8B88A',
                        '#C99A4B',
                        '#9B86D6',
                        '#D0675A',
                        '#5FA8B2',
                        '#D48CA6',
                      ].map((hex) => {
                        const activeColor =
                          selectedZone.customColor || ZONE_META[selectedZone.type].color;
                        return (
                          <button
                            key={hex}
                            type="button"
                            disabled={Boolean(selectedZone.locked)}
                            onClick={() => updateZone(selectedZone.id, { customColor: hex })}
                            style={{ backgroundColor: hex }}
                            className={`w-4 h-4 rounded-[2px] border transition-transform ${
                              activeColor === hex
                                ? 'border-white scale-110'
                                : 'border-transparent opacity-80 hover:opacity-100'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[var(--muted)] mb-1">
                      Parent Module
                    </label>
                    <select
                      value={selectedZone.moduleId}
                      disabled={Boolean(selectedZone.locked)}
                      onChange={(e) => {
                        const mod = layout.modules.find((m) => m.id === e.target.value);
                        if (mod) {
                          updateZone(selectedZone.id, {
                            moduleId: mod.id,
                            position: [
                              mod.position[0],
                              mod.position[1],
                              mod.position[2] + mod.radius * 0.5,
                            ],
                            rotation: [0, mod.rotation[1] || 0, 0],
                          });
                        }
                      }}
                      className="w-full px-2 py-1.5 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)] disabled:opacity-50 focus:outline-none focus:border-[var(--accent)]"
                    >
                      {layout.modules
                        .filter(
                          (m) =>
                            m.shape === 'cylinder' ||
                            m.shape === 'node' ||
                            m.id === selectedZone.moduleId
                        )
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <div className="text-[11px] text-[var(--muted)] mb-1">Position (m)</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                        <label key={axis} className="block">
                          <span className="text-[11px] text-[var(--muted)]">{axis}</span>
                          <input
                            type="number"
                            disabled={Boolean(selectedZone.locked)}
                            step={snapEnabled ? 0.25 : 0.1}
                            value={selectedZone.position[idx as 0 | 1 | 2]}
                            onChange={(e) =>
                              handlePositionChange(
                                selectedZone,
                                idx as 0 | 1 | 2,
                                parseFloat(e.target.value || '0')
                              )
                            }
                            className="w-full mt-0.5 px-1.5 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[11px] text-[var(--text)] disabled:opacity-50 focus:outline-none focus:border-[var(--accent)]"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] text-[var(--muted)]">Rotation Y (°)</span>
                      <button
                        type="button"
                        disabled={Boolean(selectedZone.locked)}
                        onClick={() => rotateSelectedZones([selectedZone.id])}
                        className="px-1.5 py-0.5 text-[10px] rounded-[3px] bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--text)] disabled:opacity-50"
                      >
                        +90°
                      </button>
                    </div>
                    <input
                      type="number"
                      disabled={Boolean(selectedZone.locked)}
                      step={15}
                      value={Math.round(((selectedZone.rotation[1] || 0) * 180) / Math.PI)}
                      onChange={(e) => {
                        const deg = parseFloat(e.target.value || '0');
                        const rad = Number((((deg * Math.PI) / 180) % (Math.PI * 2)).toFixed(3));
                        updateZone(selectedZone.id, { rotation: [0, rad, 0] });
                      }}
                      className="w-full px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[11px] text-[var(--text)] disabled:opacity-50 focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  <div>
                    <div className="text-[11px] text-[var(--muted)] mb-1">
                      Dimensions L × H × W (m)
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['L', 'H', 'W'] as const).map((dimLabel, idx) => (
                        <label key={dimLabel} className="block">
                          <span className="text-[11px] text-[var(--muted)]">{dimLabel}</span>
                          <input
                            type="number"
                            disabled={Boolean(selectedZone.locked)}
                            min={0.5}
                            max={8}
                            step={0.1}
                            value={selectedZone.dimensions[idx as 0 | 1 | 2]}
                            onChange={(e) =>
                              handleDimensionChange(
                                selectedZone,
                                idx as 0 | 1 | 2,
                                parseFloat(e.target.value || '1')
                              )
                            }
                            className="w-full mt-0.5 px-1.5 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[11px] text-[var(--text)] disabled:opacity-50 focus:outline-none focus:border-[var(--accent)]"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[var(--line)] text-[11px]">
                    <span className="text-[var(--muted)]">Volume &amp; Noise</span>
                    <span className="font-mono tabular-nums text-[var(--text)]">
                      {selectedZone.volume.toFixed(2)} m³ · {ZONE_META[selectedZone.type].ncLabel}
                    </span>
                  </div>
                </div>
              ) : selectedModule ? (
                (() => {
                  const wall = HABITAT_RULES.hullWallThicknessM;
                  const innerR = Math.max(0.25, selectedModule.radius - wall);
                  const innerWidthM = Number((innerR * 2).toFixed(2));
                  const innerVolM3 = Number(
                    (Math.PI * innerR * innerR * selectedModule.length).toFixed(1)
                  );
                  const modDeg = Math.round(((selectedModule.rotation[1] || 0) * 180) / Math.PI);
                  return (
                    <div className="space-y-3 text-[12px]">
                      <div>
                        <label className="block text-[11px] text-[var(--muted)] mb-1">
                          Module Name
                        </label>
                        <input
                          type="text"
                          value={selectedModule.name}
                          onChange={(e) =>
                            updateModule(selectedModule.id, { name: e.target.value })
                          }
                          className="w-full px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                        />
                      </div>

                      <div className="flex justify-between text-[11px]">
                        <span className="text-[var(--muted)]">Shape</span>
                        <span className="text-[var(--text)] capitalize">
                          {selectedModule.shape.replace('_', ' ')}
                        </span>
                      </div>

                      <div>
                        <div className="text-[11px] text-[var(--muted)] mb-1">Position (m)</div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                            <label key={axis} className="block">
                              <span className="text-[11px] text-[var(--muted)]">{axis}</span>
                              <input
                                type="number"
                                step={0.25}
                                value={selectedModule.position[idx as 0 | 1 | 2]}
                                onChange={(e) => {
                                  const parsed = parseFloat(e.target.value);
                                  if (!Number.isFinite(parsed)) return;
                                  const nextPos = [...selectedModule.position] as [
                                    number,
                                    number,
                                    number,
                                  ];
                                  nextPos[idx as 0 | 1 | 2] = parsed;
                                  updateModule(selectedModule.id, { position: nextPos });
                                }}
                                className="w-full mt-0.5 px-1.5 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                              />
                            </label>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[11px] text-[var(--muted)]">Rotation Y (°)</span>
                          <button
                            type="button"
                            onClick={() =>
                              updateModule(selectedModule.id, {
                                rotation: [
                                  0,
                                  Number(
                                    (((selectedModule.rotation[1] || 0) + Math.PI / 2) %
                                      (Math.PI * 2)
                                    ).toFixed(3)
                                  ),
                                  0,
                                ],
                              })
                            }
                            className="px-1.5 py-0.5 text-[10px] rounded-[3px] bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--text)]"
                          >
                            +90°
                          </button>
                        </div>
                        <input
                          type="number"
                          step={15}
                          value={modDeg}
                          onChange={(e) => {
                            const deg = parseFloat(e.target.value || '0');
                            const rad = Number(
                              (((deg * Math.PI) / 180) % (Math.PI * 2)).toFixed(3)
                            );
                            updateModule(selectedModule.id, { rotation: [0, rad, 0] });
                          }}
                          className="w-full px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] text-[var(--muted)]">
                            Inner Width (m)
                          </label>
                          <span className="font-mono tabular-nums text-[var(--accent)] text-[11px]">
                            {innerWidthM.toFixed(2)} m
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min={2.6}
                            max={8.2}
                            step={0.1}
                            value={innerWidthM}
                            onPointerDown={() => pushHistorySnapshot()}
                            onChange={(e) => {
                              const nextInner = parseFloat(e.target.value);
                              updateModule(
                                selectedModule.id,
                                { radius: nextInner / 2 + wall },
                                false
                              );
                            }}
                            className="flex-1 accent-[var(--accent)]"
                          />
                          <input
                            type="number"
                            min={2.6}
                            max={8.2}
                            step={0.1}
                            value={innerWidthM}
                            onChange={(e) => {
                              const nextInner = parseFloat(e.target.value || '4.2');
                              updateModule(selectedModule.id, {
                                radius: nextInner / 2 + wall,
                              });
                            }}
                            className="w-14 px-1.5 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] text-[var(--muted)] mb-1">
                          Length (m)
                        </label>
                        <input
                          type="number"
                          min={2.0}
                          max={16.0}
                          step={0.2}
                          value={selectedModule.length}
                          onChange={(e) =>
                            updateModule(selectedModule.id, {
                              length: parseFloat(e.target.value || '8.0'),
                            })
                          }
                          className="w-full px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                        />
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[var(--line)] text-[11px]">
                        <span className="text-[var(--muted)]">Hull Volume</span>
                        <span className="font-mono tabular-nums text-[var(--text)]">
                          {innerVolM3.toFixed(1)} m³
                        </span>
                      </div>
                    </div>
                  );
                })()
              ) : selectedHatch ? (
                <div className="space-y-3 text-[12px]">
                  <div>
                    <label className="block text-[11px] text-[var(--muted)] mb-1">
                      Hatch Label
                    </label>
                    <input
                      type="text"
                      value={selectedHatch.label}
                      onChange={(e) =>
                        updateHatch(selectedHatch.id, { label: e.target.value })
                      }
                      className="w-full px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  <div>
                    <div className="text-[11px] text-[var(--muted)] mb-1">Position (m)</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                        <label key={axis} className="block">
                          <span className="text-[11px] text-[var(--muted)]">{axis}</span>
                          <input
                            type="number"
                            step={0.25}
                            value={selectedHatch.position[idx as 0 | 1 | 2]}
                            onChange={(e) => {
                              const parsed = parseFloat(e.target.value);
                              if (!Number.isFinite(parsed)) return;
                              const nextPos = [...selectedHatch.position] as [
                                number,
                                number,
                                number,
                              ];
                              nextPos[idx as 0 | 1 | 2] = parsed;
                              updateHatch(selectedHatch.id, { position: nextPos });
                            }}
                            className="w-full mt-0.5 px-1.5 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="block">
                      <span className="block text-[11px] text-[var(--muted)] mb-1">Module A</span>
                      <select
                        value={selectedHatch.moduleAId}
                        onChange={(e) =>
                          updateHatch(selectedHatch.id, { moduleAId: e.target.value })
                        }
                        className="w-full px-1.5 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                      >
                        {layout.modules.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="block text-[11px] text-[var(--muted)] mb-1">Module B</span>
                      <select
                        value={selectedHatch.moduleBId || ''}
                        onChange={(e) =>
                          updateHatch(selectedHatch.id, {
                            moduleBId: e.target.value ? e.target.value : null,
                          })
                        }
                        className="w-full px-1.5 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                      >
                        <option value="">Exterior EVA</option>
                        {layout.modules.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[var(--line)]">
                    <span className="text-[var(--muted)]">Exit Hatch</span>
                    <button
                      type="button"
                      onClick={() => toggleHatchExit(selectedHatch.id)}
                      className="px-2 py-1 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[11px] text-[var(--text)] hover:border-[var(--muted)]"
                    >
                      {selectedHatch.isExit ? 'Active Exit' : 'Internal'}
                    </button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted)]">BFS Blockage</span>
                    <button
                      type="button"
                      onClick={() => toggleHatchBlocked(selectedHatch.id)}
                      className={`px-2 py-1 rounded-[3px] border text-[11px] ${
                        selectedHatch.blocked
                          ? 'bg-[var(--bg)] border-[var(--danger)] text-[var(--danger)]'
                          : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)]'
                      }`}
                    >
                      {selectedHatch.blocked ? 'Blocked' : 'Open'}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[var(--muted)] text-[11px] leading-relaxed">
                  Select any zone, module, or hatch in the viewport to edit placement and properties.
                </p>
              )}

              {/* Always-Accessible Live Mission Rules & Target Updates */}
              <div className="pt-3 border-t border-[var(--line)] space-y-2.5 text-[12px]">
                <button
                  type="button"
                  onClick={() => setRulesPanelOpen((v) => !v)}
                  className="w-full flex items-center justify-between text-left"
                >
                  <span className="text-[12px] font-semibold text-[var(--text)]">
                    Mission Rules &amp; Live Targets
                  </span>
                  {rulesPanelOpen ? (
                    <ChevronUp className="w-3.5 h-3.5 text-[var(--muted)]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--muted)]" />
                  )}
                </button>

                {rulesPanelOpen && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[11px] text-[var(--muted)]">Crew Size</span>
                        <input
                          type="number"
                          min={1}
                          max={16}
                          step={1}
                          value={layout.mission.crewSize}
                          onChange={(e) =>
                            updateMissionLive({
                              crewSize: parseInt(e.target.value || '1', 10),
                            })
                          }
                          className="w-full mt-0.5 px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] text-[var(--muted)]">Days</span>
                        <input
                          type="number"
                          min={1}
                          max={1500}
                          step={1}
                          value={layout.mission.missionDays}
                          onChange={(e) =>
                            updateMissionLive({
                              missionDays: parseInt(e.target.value || '1', 10),
                            })
                          }
                          className="w-full mt-0.5 px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                        />
                      </label>
                    </div>

                    <label className="block">
                      <span className="block text-[11px] text-[var(--muted)] mb-1">
                        Topology Rule
                      </span>
                      <select
                        value={layout.mission.habitatShape}
                        onChange={(e) =>
                          updateMissionLive({
                            habitatShape: e.target.value as 'single_cylinder' | 'modular_station',
                          })
                        }
                        className="w-full px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                      >
                        <option value="modular_station">Modular Station</option>
                        <option value="single_cylinder">Single Cylinder</option>
                      </select>
                    </label>

                    <div>
                      <div className="text-[11px] text-[var(--muted)] mb-1">Required Zones</div>
                      <div className="flex flex-wrap gap-1">
                        {ALL_ZONE_TYPES.map((zt) => {
                          const active = layout.mission.requiredZones.includes(zt);
                          return (
                            <button
                              key={zt}
                              type="button"
                              onClick={() => {
                                const next = active
                                  ? layout.mission.requiredZones.filter((t) => t !== zt)
                                  : [...layout.mission.requiredZones, zt];
                                updateMissionLive({ requiredZones: next });
                              }}
                              className={`px-1.5 py-0.5 rounded-[2px] border text-[10px] transition-colors ${
                                active
                                  ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--text)]'
                                  : 'bg-[var(--bg)] border-[var(--line)] text-[var(--muted)] opacity-65 hover:opacity-100'
                              }`}
                            >
                              {ZONE_META[zt].shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Live Target Readouts */}
                    <div className="p-2 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] space-y-1.5 text-[11px]">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--muted)]">
                        Live Mission Targets
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Target NHV / Crew</span>
                        <span
                          className={`font-mono tabular-nums ${
                            validation.volumeStats.volumePerCrew >=
                            validation.volumeStats.targetVolumePerCrew
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--danger)]'
                          }`}
                        >
                          {validation.volumeStats.volumePerCrew.toFixed(1)} /{' '}
                          {validation.volumeStats.targetVolumePerCrew.toFixed(1)} m³
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Total NHV Target</span>
                        <span className="font-mono tabular-nums text-[var(--text)]">
                          {validation.volumeStats.netHabitableVolume.toFixed(1)} /{' '}
                          {(
                            validation.volumeStats.targetVolumePerCrew * layout.mission.crewSize
                          ).toFixed(1)}{' '}
                          m³
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Sleep–Exercise Buffer</span>
                        <span className="font-mono tabular-nums text-[var(--text)]">
                          &ge; 3.2 m (NC-30)
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Corridor Width</span>
                        <span className="font-mono tabular-nums text-[var(--text)]">
                          &ge; {HABITAT_RULES.minCorridorWidthM} m
                        </span>
                      </div>

                      {layout.mission.requiredZones.length > 0 && (
                        <div className="pt-1.5 border-t border-[var(--line)] space-y-1">
                          {layout.mission.requiredZones.map((zt) => {
                            const reqVol = computeRequiredZoneVolume(zt, layout.mission);
                            const placedVol = layout.zones
                              .filter((z) => z.type === zt)
                              .reduce((sum, z) => sum + z.volume, 0);
                            const ok = placedVol >= reqVol;
                            return (
                              <div
                                key={`target-${zt}`}
                                className="flex items-center justify-between text-[10px]"
                              >
                                <span className="text-[var(--muted)]">
                                  {ZONE_META[zt].shortLabel} Vol
                                </span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    placedVol === 0
                                      ? 'text-[var(--danger)]'
                                      : ok
                                      ? 'text-[var(--text)]'
                                      : 'text-[var(--warning)]'
                                  }`}
                                >
                                  {placedVol.toFixed(1)} / {reqVol.toFixed(1)} m³
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Ctrl+K / Cmd+K Action Search Modal */}
      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onOpenCheck={handleOpenCheck}
        onOpenSave={() => {
          setSaveName(`${layout.name} v${(layout.version || 1) + 1}`);
          setSaveDialogOpen(true);
        }}
        onExportJson={handleExportJson}
        onTriggerImport={() => importFileInputRef.current?.click()}
        onToggleLeftPanel={() => setLeftOpen((v) => !v)}
        onToggleRightPanel={() => setRightOpen((v) => !v)}
      />

      {/* Save Snapshot Modal */}
      {saveDialogOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleQuickSave}
            className="w-full max-w-md bg-[var(--panel)] border border-[var(--line)] rounded-[3px] p-4 space-y-4"
          >
            <h3 className="text-[16px] font-semibold text-[var(--text)]">Save Layout Snapshot</h3>
            <p className="text-[12px] text-[var(--muted)]">
              Saves current layout (
              <span className="font-mono tabular-nums text-[var(--text)]">
                {validation.totalScore}/100
              </span>
              ) for comparison.
            </p>
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-2">Version Name</label>
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                autoFocus
                className="w-full px-2 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--line)]">
              <button
                type="button"
                onClick={() => setSaveDialogOpen(false)}
                className="px-4 py-1.5 text-[12px] text-[var(--muted)] bg-[var(--bg)] border border-[var(--line)] rounded-[3px] hover:text-[var(--text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-[12px] font-semibold bg-[var(--accent)] text-[var(--bg)] rounded-[3px] hover:opacity-90"
              >
                Save Snapshot
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Keyboard Shortcuts Cheat-Sheet Modal (?) */}
      {shortcutsOpen && (
        <div
          onClick={() => setShortcutsOpen(false)}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-[var(--panel)] border border-[var(--line)] rounded-[3px] overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[var(--text)]">
                Keyboard Shortcuts
              </h3>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-[12px] max-h-[75vh] overflow-y-auto">
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-[var(--accent)] uppercase tracking-wider">
                  Zones &amp; Tools
                </div>
                {[
                  ['Ctrl/Cmd + K', 'Search any action'],
                  ['V / Esc', 'Select tool / Deselect'],
                  ['1 – 7', 'Add Sleep, Exercise, Hygiene, Food, Work, Medical, Storage'],
                  ['Arrows / Shift', 'Nudge selected zone(s) 0.1 m / 0.5 m'],
                  ['R', 'Rotate selected zone(s) 90°'],
                  ['Del / Backspace', 'Remove selected unlocked zone(s)'],
                  ['Ctrl/Cmd + D', 'Duplicate selected zone(s)'],
                ].map(([k, desc]) => (
                  <div
                    key={k}
                    className="flex items-start justify-between gap-3 py-1 border-b border-[var(--line)]"
                  >
                    <span className="font-mono text-[var(--text)] shrink-0">{k}</span>
                    <span className="text-[var(--muted)] text-right">{desc}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-[var(--accent)] uppercase tracking-wider">
                  View, Overlays &amp; File
                </div>
                {[
                  ['Space + Drag', 'Pan 2D plan'],
                  ['Mouse Wheel', 'Zoom 2D plan toward cursor'],
                  ['F', 'Fit layout & reset camera'],
                  ['G / M', 'Toggle Grid / Measurements'],
                  ['N / E', 'Toggle Noise Map / Exit Routes'],
                  ['Ctrl/Cmd + Z / Y', 'Undo / Redo'],
                  ['Ctrl/Cmd + S', 'Save layout snapshot'],
                ].map(([k, desc]) => (
                  <div
                    key={k}
                    className="flex items-start justify-between gap-3 py-1 border-b border-[var(--line)]"
                  >
                    <span className="font-mono text-[var(--text)] shrink-0">{k}</span>
                    <span className="text-[var(--muted)] text-right">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Blueprint Import & Draw Floor Plan Modal */}
      <BlueprintImportModal
        open={blueprintModalOpen}
        onClose={() => setBlueprintModalOpen(false)}
      />

      {/* Custom Zone Builder Modal */}
      <CustomZoneModal
        open={customZoneModalOpen}
        onClose={() => setCustomZoneModalOpen(false)}
      />
    </div>
  );
};
