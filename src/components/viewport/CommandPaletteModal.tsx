import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import { STARTER_TEMPLATES } from '../../engine/plan2dHelpers';
import { ZONE_META } from '../../engine/rulesEngine';
import { useHabiForgeStore, ZONE_SHORTCUT_ORDER } from '../../store/useHabiForgeStore';

export interface CommandItem {
  id: string;
  label: string;
  group: 'Tools' | 'Add' | 'View' | 'Analyse' | 'File' | 'Navigate';
  shortcut?: string;
  keywords?: string;
  disabled?: boolean;
  run: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  onOpenCheck: () => void;
  onOpenSave: () => void;
  onExportJson: () => void;
  onTriggerImport: () => void;
  onToggleLeftPanel: () => void;
  onToggleRightPanel: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  onOpenCheck,
  onOpenSave,
  onExportJson,
  onTriggerImport,
  onToggleLeftPanel,
  onToggleRightPanel,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedId = useHabiForgeStore((s) => s.selectedId);
  const selectedKind = useHabiForgeStore((s) => s.selectedKind);
  const selectedZoneIds = useHabiForgeStore((s) => s.selectedZoneIds);
  const history = useHabiForgeStore((s) => s.history);
  const future = useHabiForgeStore((s) => s.future);
  const firstPersonMode = useHabiForgeStore((s) => s.firstPersonMode);
  const activeSimTool = useHabiForgeStore((s) => s.activeSimTool);

  const setEditorTool = useHabiForgeStore((s) => s.setEditorTool);
  const undo = useHabiForgeStore((s) => s.undo);
  const redo = useHabiForgeStore((s) => s.redo);
  const duplicateZones = useHabiForgeStore((s) => s.duplicateZones);
  const rotateSelectedZones = useHabiForgeStore((s) => s.rotateSelectedZones);
  const deleteZones = useHabiForgeStore((s) => s.deleteZones);
  const addZone = useHabiForgeStore((s) => s.addZone);
  const addModule = useHabiForgeStore((s) => s.addModule);
  const setViewMode = useHabiForgeStore((s) => s.setViewMode);
  const setCameraPreset = useHabiForgeStore((s) => s.setCameraPreset);
  const setCameraFov = useHabiForgeStore((s) => s.setCameraFov);
  const toggleCutawayView = useHabiForgeStore((s) => s.toggleCutawayView);
  const startCinematicEnter = useHabiForgeStore((s) => s.startCinematicEnter);
  const startCinematicExit = useHabiForgeStore((s) => s.startCinematicExit);
  const toggleGrid = useHabiForgeStore((s) => s.toggleGrid);
  const toggleLabels = useHabiForgeStore((s) => s.toggleLabels);
  const toggleMeasurements = useHabiForgeStore((s) => s.toggleMeasurements);
  const toggleExplodedView = useHabiForgeStore((s) => s.toggleExplodedView);
  const toggleReduceMotion = useHabiForgeStore((s) => s.toggleReduceMotion);
  const toggleAstronaut = useHabiForgeStore((s) => s.toggleAstronaut);
  const toggleSnap = useHabiForgeStore((s) => s.toggleSnap);
  const toggleNoiseHeatmap = useHabiForgeStore((s) => s.toggleNoiseHeatmap);
  const toggleEmergencyMode = useHabiForgeStore((s) => s.toggleEmergencyMode);
  const setActiveSimTool = useHabiForgeStore((s) => s.setActiveSimTool);
  const setBreakTestShowSweep = useHabiForgeStore((s) => s.setBreakTestShowSweep);
  const stopAllSimulations = useHabiForgeStore((s) => s.stopAllSimulations);
  const runOptimizer = useHabiForgeStore((s) => s.runOptimizer);
  const applyStarterTemplate = useHabiForgeStore((s) => s.applyStarterTemplate);
  const setScreen = useHabiForgeStore((s) => s.setScreen);
  const setBlueprintModalOpen = useHabiForgeStore((s) => s.setBlueprintModalOpen);
  const setCustomZoneModalOpen = useHabiForgeStore((s) => s.setCustomZoneModalOpen);

  const hasZoneSel = selectedZoneIds.length > 0 || (selectedKind === 'zone' && Boolean(selectedId));

  const commands = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      {
        id: 'tool-select',
        label: 'Select tool',
        group: 'Tools',
        shortcut: 'V',
        keywords: 'cursor pointer box select',
        run: () => setEditorTool('select'),
      },
      {
        id: 'tool-move',
        label: 'Move selected zone or module',
        group: 'Tools',
        keywords: 'drag position translate arrows',
        run: () => setEditorTool('move'),
      },
      {
        id: 'tool-measure-cad',
        label: 'Measure distance in 2D CAD',
        group: 'Tools',
        keywords: 'ruler dimension distance meter cad',
        run: () => setEditorTool('measure'),
      },
      {
        id: 'tool-draw-mod',
        label: 'Draw new module on 2D plan',
        group: 'Tools',
        keywords: 'cad draw cylinder create module',
        run: () => {
          setViewMode('2d');
          setEditorTool('draw_module');
        },
      },
      {
        id: 'tool-connect-mod',
        label: 'Connect two modules with hatch',
        group: 'Tools',
        keywords: 'link corridor hatch attach',
        run: () => setEditorTool('connect'),
      },
      {
        id: 'tool-rotate',
        label: 'Rotate selected zone(s) 90°',
        group: 'Tools',
        shortcut: 'R',
        keywords: 'turn orient',
        disabled: !hasZoneSel,
        run: () => rotateSelectedZones(),
      },
      {
        id: 'tool-duplicate',
        label: 'Duplicate selected zone(s)',
        group: 'Tools',
        shortcut: 'Ctrl+D',
        disabled: !hasZoneSel,
        run: () => duplicateZones(),
      },
      {
        id: 'tool-delete',
        label: 'Delete selected zone(s)',
        group: 'Tools',
        shortcut: 'Del',
        disabled: !hasZoneSel,
        run: () => deleteZones(),
      },
      {
        id: 'tool-undo',
        label: 'Undo last edit',
        group: 'Tools',
        shortcut: 'Ctrl+Z',
        disabled: history.length === 0,
        run: () => undo(),
      },
      {
        id: 'tool-redo',
        label: 'Redo last edit',
        group: 'Tools',
        shortcut: 'Ctrl+Y',
        disabled: future.length === 0,
        run: () => redo(),
      },
      {
        id: 'tool-check',
        label: 'Check rules & rule explainer',
        group: 'Tools',
        keywords: 'warnings issues violations source limits',
        run: () => onOpenCheck(),
      },
      {
        id: 'tool-fix',
        label: 'Fix layout issues (Auto-arrange)',
        group: 'Tools',
        keywords: 'optimizer repair swap move',
        run: () => runOptimizer(),
      },
      {
        id: 'tool-break-test',
        label: 'Break test (block hatches & find fixes)',
        group: 'Tools',
        keywords: 'spof single point of failure hatch egress',
        run: () => setActiveSimTool('break_test'),
      },
      {
        id: 'tool-break-all',
        label: 'Test all hatches (SPOF sweep)',
        group: 'Analyse',
        keywords: 'break test every hatch failure single point',
        run: () => {
          setActiveSimTool('break_test');
          setBreakTestShowSweep(true);
        },
      },
      {
        id: 'tool-save',
        label: 'Save layout snapshot',
        group: 'File',
        shortcut: 'Ctrl+S',
        run: () => onOpenSave(),
      },
      ...(activeSimTool
        ? [
            {
              id: 'sim-stop',
              label: 'Stop active overlay / simulation',
              group: 'Analyse' as const,
              run: () => stopAllSimulations(),
            },
          ]
        : []),

      // Custom Zone & Blueprint Import
      {
        id: 'add-custom-zone',
        label: 'Create custom zone (any name & color)...',
        group: 'Add',
        keywords: 'custom room own zone label studio greenhouse command',
        run: () => setCustomZoneModalOpen(true),
      },
      {
        id: 'file-import-blueprint',
        label: 'Import blueprint (PNG/JPG/PDF) or draw floor plan...',
        group: 'File',
        keywords: 'blueprint image pdf trace detect rooms convert 3d',
        run: () => setBlueprintModalOpen(true),
      },
      // Add zones 1-7
      ...ZONE_SHORTCUT_ORDER.map((zt, idx) => ({
        id: `add-zone-${zt}`,
        label: `Add ${ZONE_META[zt].label}`,
        group: 'Add' as const,
        shortcut: String(idx + 1),
        keywords: `zone ${zt} place new`,
        run: () => addZone(zt),
      })),
      {
        id: 'add-mod-cyl',
        label: 'Add Cylinder module',
        group: 'Add',
        run: () => addModule('cylinder'),
      },
      {
        id: 'add-mod-node',
        label: 'Add Hub Node module',
        group: 'Add',
        run: () => addModule('node'),
      },
      {
        id: 'add-mod-dock',
        label: 'Add Dock Exit module',
        group: 'Add',
        run: () => addModule('docking_port'),
      },
      {
        id: 'add-mod-eclss',
        label: 'Add ECLSS Life-Support unit',
        group: 'Add',
        run: () => addModule('life_support'),
      },

      // View
      {
        id: 'view-2d',
        label: 'Switch to 2D Focus (2D CAD + 3D Preview)',
        group: 'View',
        run: () => setViewMode('2d'),
      },
      {
        id: 'view-split',
        label: 'Switch to Split View (2D + 3D side by side)',
        group: 'View',
        run: () => setViewMode('split'),
      },
      {
        id: 'view-3d',
        label: 'Switch to 3D Focus (3D + 2D Floor Plan)',
        group: 'View',
        run: () => setViewMode('3d'),
      },
      {
        id: 'cam-persp',
        label: 'Camera: Perspective',
        group: 'View',
        run: () => setCameraPreset('perspective'),
      },
      {
        id: 'cam-front',
        label: 'Camera: Front View',
        group: 'View',
        run: () => setCameraPreset('front'),
      },
      {
        id: 'cam-side',
        label: 'Camera: Side View',
        group: 'View',
        run: () => setCameraPreset('side'),
      },
      {
        id: 'cam-ortho',
        label: 'Camera: Orthographic',
        group: 'View',
        run: () => setCameraPreset('orthographic'),
      },
      {
        id: 'cam-top',
        label: 'Camera: Top View',
        group: 'View',
        run: () => setCameraPreset('top'),
      },
      {
        id: 'cam-fit',
        label: 'Fit station & reset camera',
        group: 'View',
        shortcut: 'F',
        run: () => {
          window.dispatchEvent(new CustomEvent('habiforge:fit2d'));
          setCameraPreset('reset');
        },
      },
      {
        id: 'view-cutaway',
        label: 'Toggle Cutaway hull',
        group: 'View',
        run: () => toggleCutawayView(),
      },
      {
        id: 'view-enter',
        label: firstPersonMode ? 'Exit interior walkthrough' : 'Enter habitat interior',
        group: 'View',
        run: () => (firstPersonMode ? startCinematicExit() : startCinematicEnter()),
      },
      {
        id: 'view-grid',
        label: 'Toggle Grid',
        group: 'View',
        shortcut: 'G',
        run: () => toggleGrid(),
      },
      {
        id: 'view-labels',
        label: 'Toggle Labels',
        group: 'View',
        run: () => toggleLabels(),
      },
      {
        id: 'view-measure',
        label: 'Toggle Measurements & Dimensions',
        group: 'View',
        shortcut: 'M',
        run: () => toggleMeasurements(),
      },
      {
        id: 'view-explode',
        label: 'Toggle Exploded view',
        group: 'View',
        run: () => toggleExplodedView(),
      },
      {
        id: 'view-reduce-motion',
        label: 'Toggle Reduce motion',
        group: 'View',
        run: () => toggleReduceMotion(),
      },
      {
        id: 'view-astronaut',
        label: 'Toggle 1.7 m Astronaut scale figure',
        group: 'View',
        run: () => toggleAstronaut(),
      },
      {
        id: 'view-snap',
        label: 'Toggle 0.25 m Snap',
        group: 'View',
        run: () => toggleSnap(),
      },
      {
        id: 'view-left',
        label: 'Toggle Zones side panel',
        group: 'View',
        run: () => onToggleLeftPanel(),
      },
      {
        id: 'view-right',
        label: 'Toggle Score & Inspector panel',
        group: 'View',
        run: () => onToggleRightPanel(),
      },
      ...([60, 70, 80] as const).map((fov) => ({
        id: `view-fov-${fov}`,
        label: `Set Camera FOV ${fov}°`,
        group: 'View' as const,
        run: () => setCameraFov(fov),
      })),

      // Analyse
      {
        id: 'ana-noise',
        label: 'Noise map overlay',
        group: 'Analyse',
        shortcut: 'N',
        keywords: 'acoustic nc decibel heatmap',
        run: () => toggleNoiseHeatmap(),
      },
      {
        id: 'ana-exits',
        label: 'Exit routes overlay',
        group: 'Analyse',
        shortcut: 'E',
        keywords: 'bfs egress emergency path',
        run: () => toggleEmergencyMode(),
      },
      {
        id: 'ana-stress',
        label: 'Mission stress test (Crew & Days sliders)',
        group: 'Analyse',
        keywords: 'crew size duration limits failure',
        run: () => setActiveSimTool('stress_test'),
      },
      {
        id: 'ana-crew-day',
        label: 'Crew day 24h simulation',
        group: 'Analyse',
        run: () => setActiveSimTool('crew_day'),
      },
      {
        id: 'ana-drill',
        label: 'Emergency drill (First-person evacuation)',
        group: 'Analyse',
        run: () => setActiveSimTool('emergency_drill'),
      },
      {
        id: 'ana-clearance',
        label: 'Clearance check (Corridor & hatch envelope)',
        group: 'Analyse',
        run: () => setActiveSimTool('body_clearance'),
      },

      // File & Navigation
      {
        id: 'file-compare',
        label: 'Compare saved layouts',
        group: 'File',
        run: () => setScreen('compare'),
      },
      {
        id: 'file-import',
        label: 'Import layout JSON',
        group: 'File',
        keywords: 'load upload file',
        run: () => onTriggerImport(),
      },
      {
        id: 'file-export-json',
        label: 'Export JSON',
        group: 'File',
        keywords: 'download save',
        run: () => onExportJson(),
      },
      {
        id: 'file-report',
        label: 'Engineering report',
        group: 'File',
        keywords: 'print pdf summary',
        run: () => setScreen('report'),
      },
      ...STARTER_TEMPLATES.map((tpl) => ({
        id: `tpl-${tpl.id}`,
        label: `Load template: ${tpl.name}`,
        group: 'File' as const,
        run: () => applyStarterTemplate(tpl.id),
      })),
      {
        id: 'nav-overview',
        label: 'Go to Overview',
        group: 'Navigate',
        run: () => setScreen('landing'),
      },
      {
        id: 'nav-mission',
        label: 'Go to Mission setup',
        group: 'Navigate',
        run: () => setScreen('mission'),
      },
      {
        id: 'nav-generate',
        label: 'Go to Generate variants',
        group: 'Navigate',
        run: () => setScreen('generate'),
      },
      {
        id: 'nav-references',
        label: 'Go to References & sources',
        group: 'Navigate',
        run: () => setScreen('references'),
      },
    ];
    return items;
  }, [
    hasZoneSel,
    history.length,
    future.length,
    firstPersonMode,
    activeSimTool,
    setEditorTool,
    rotateSelectedZones,
    duplicateZones,
    deleteZones,
    undo,
    redo,
    onOpenCheck,
    runOptimizer,
    setActiveSimTool,
    setBreakTestShowSweep,
    onOpenSave,
    stopAllSimulations,
    addZone,
    addModule,
    setViewMode,
    setCameraPreset,
    toggleCutawayView,
    startCinematicEnter,
    startCinematicExit,
    toggleGrid,
    toggleLabels,
    toggleMeasurements,
    toggleExplodedView,
    toggleReduceMotion,
    toggleAstronaut,
    toggleSnap,
    onToggleLeftPanel,
    onToggleRightPanel,
    setCameraFov,
    toggleNoiseHeatmap,
    toggleEmergencyMode,
    setScreen,
    onTriggerImport,
    onExportJson,
    applyStarterTemplate,
    setBlueprintModalOpen,
    setCustomZoneModalOpen,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        (c.keywords && c.keywords.toLowerCase().includes(q))
    );
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const executeItem = (item?: CommandItem) => {
    if (!item || item.disabled) return;
    onClose();
    item.run();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center pt-[12vh] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-[var(--panel)] border border-[var(--line)] rounded-[3px] overflow-hidden"
      >
        <div className="px-3 py-2.5 border-b border-[var(--line)] flex items-center gap-2.5">
          <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) =>
                  filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                executeItem(filtered[activeIdx]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="Search actions, views, simulations, zones..."
            className="flex-1 bg-transparent text-[13px] text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <span className="text-[11px] font-mono text-[var(--muted)] border border-[var(--line)] px-1.5 py-0.5 rounded-[3px]">
            ESC
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="max-h-[54vh] overflow-y-auto divide-y divide-[var(--line)]">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-[12px] text-[var(--muted)]">
              No actions match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isActive = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => executeItem(item)}
                  className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-3 text-[12px] transition-colors ${
                    item.disabled
                      ? 'opacity-40 cursor-not-allowed'
                      : isActive
                      ? 'bg-[var(--bg)] text-[var(--accent)]'
                      : 'text-[var(--text)] hover:bg-[var(--bg)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-16 text-[11px] font-mono text-[var(--muted)] shrink-0">
                      {item.group}
                    </span>
                    <span className="truncate font-medium">{item.label}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.shortcut && (
                      <span className="text-[11px] font-mono text-[var(--muted)] border border-[var(--line)] px-1.5 py-0.5 rounded-[3px]">
                        {item.shortcut}
                      </span>
                    )}
                    {isActive && !item.disabled && (
                      <CornerDownLeft className="w-3 h-3 text-[var(--accent)]" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
