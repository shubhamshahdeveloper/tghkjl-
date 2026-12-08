import { create } from 'zustand';
import {
  DEFAULT_SAMPLE_MISSION,
  generateLayoutVariant,
  generateThreeLayouts,
} from '../engine/generator';
import {
  checkCorridorAndHatchBlockage,
  checkZoneWithinModuleCylinder,
  moduleLocalToWorld,
  zonesOverlap,
} from '../engine/geometry';
import { optimizeHabitatLayout } from '../engine/optimizer';
import {
  buildStarterTemplateLayout,
  type StarterTemplateMeta,
} from '../engine/plan2dHelpers';
import {
  ALL_ZONE_TYPES,
  HABITAT_RULES,
  validateHabitatLayout,
  ZONE_META,
} from '../engine/rulesEngine';
import {
  type BreakTestFixCandidate,
  prepareEmergencyDrill,
} from '../engine/simulations';
import type {
  HabitatHatch,
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  MissionConfig,
  NoiseClass,
  OptimizationCandidate,
  SavedLayoutRecord,
  ValidationResult,
  Vec3,
  ZoneType,
} from '../types/habitat';

export const ZONE_SHORTCUT_ORDER: ZoneType[] = [
  'sleep',
  'exercise',
  'hygiene',
  'food',
  'work',
  'medical',
  'storage',
];

export interface CustomZoneDraft {
  name: string;
  type: ZoneType;
  color: string;
  noiseClass: NoiseClass;
  dimensions: Vec3;
}

export type AppScreen =
  | 'landing'
  | 'mission'
  | 'generate'
  | 'editor'
  | 'compare'
  | 'report'
  | 'references';

export type ViewMode = '3d' | 'split' | '2d';
export type CameraPreset = 'perspective' | 'orthographic' | 'front' | 'side' | 'top' | 'reset';
export type EditorTool =
  | 'select'
  | 'move'
  | 'rotate'
  | 'draw_module'
  | 'draw_zone'
  | 'connect'
  | 'measure';
export type SimToolId =
  | 'break_test'
  | 'crew_day'
  | 'emergency_drill'
  | 'stress_test'
  | 'body_clearance';

export interface EmergencyDrillState {
  active: boolean;
  blockedModuleId: string;
  blockedModuleName: string;
  blockedHatchIds: string[];
  targetExitHatchId: string | null;
  targetExitLabel: string;
  routePoints: Vec3[];
  showRoute: boolean;
  startedAtMs: number;
  completedSec: number | null;
}

const LOCAL_STORAGE_KEY = 'habiforge_saved_layouts_v1';
const AUTOSAVE_DRAFT_KEY = 'habiforge_autosave_draft_v1';

let _uidCounter = 1;
function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${(_uidCounter++).toString(36)}`;
}

function cloneLayout(layout: HabitatLayout): HabitatLayout {
  return JSON.parse(JSON.stringify(layout)) as HabitatLayout;
}

function sanitizeLayoutZones(layout: HabitatLayout): HabitatLayout {
  const clean = cloneLayout(layout);
  const seen = new Set<string>();
  clean.zones = clean.zones.filter((z) => {
    if (!z || !z.id || seen.has(z.id)) return false;
    seen.add(z.id);
    return true;
  });
  return clean;
}

function readBrowserSavedLayouts(): SavedLayoutRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeBrowserSavedLayouts(records: SavedLayoutRecord[]) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(records.slice(0, 30)));
  } catch {
    // Ignore storage quota errors
  }
}

function readAutosaveDraft(): { layout: HabitatLayout; savedAt: string } | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(AUTOSAVE_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      parsed.layout &&
      Array.isArray(parsed.layout.modules) &&
      Array.isArray(parsed.layout.zones) &&
      Array.isArray(parsed.layout.hatches) &&
      parsed.layout.mission
    ) {
      return {
        layout: sanitizeLayoutZones(parsed.layout as HabitatLayout),
        savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeAutosaveDraft(layout: HabitatLayout): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const savedAt = new Date().toISOString();
    localStorage.setItem(AUTOSAVE_DRAFT_KEY, JSON.stringify({ layout, savedAt }));
    return savedAt;
  } catch {
    return null;
  }
}

const restoredDraft = readAutosaveDraft();
const initialLayout = restoredDraft
  ? restoredDraft.layout
  : generateLayoutVariant(DEFAULT_SAMPLE_MISSION, 'crew_comfort');
const initialValidation = validateHabitatLayout(initialLayout);
const initialVariants = generateThreeLayouts(DEFAULT_SAMPLE_MISSION).map((layout) => ({
  layout,
  validation: validateHabitatLayout(layout),
}));

const prefersReducedMotion =
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export interface HabiForgeState {
  activeScreen: AppScreen;
  mission: MissionConfig;
  generatedVariants: { layout: HabitatLayout; validation: ValidationResult }[];
  layout: HabitatLayout;
  validation: ValidationResult;
  history: HabitatLayout[];
  future: HabitatLayout[];

  selectedId: string | null;
  selectedKind: 'zone' | 'module' | 'hatch' | null;
  selectedZoneIds: string[];
  hoveredId: string | null;
  clipboardZones: HabitatZone[];
  dragPaletteZoneType: ZoneType | null;
  lastAutosavedAt: string | null;

  viewMode: ViewMode;
  editorTool: EditorTool;
  cameraPreset: CameraPreset;
  cameraPresetNonce: number;
  cameraFocusTarget: { position: Vec3; nonce: number } | null;

  snapEnabled: boolean;
  showGrid: boolean;
  showLabels: boolean;
  showMeasurements: boolean;
  showAstronaut: boolean;
  cameraFov: number;
  cutawayView: boolean;
  explodedView: boolean;
  noiseHeatmap: boolean;
  emergencyMode: boolean;
  reduceMotion: boolean;
  flyInTrigger: number;

  hiddenZoneTypes: Record<ZoneType, boolean>;

  optimizerOpen: boolean;
  optimizationCandidates: OptimizationCandidate[];
  previewCandidateId: string | null;
  scoreAnimation: { from: number; to: number; nonce: number } | null;

  savedLayouts: SavedLayoutRecord[];
  compareIds: string[];
  storageStatus: 'mongodb' | 'server_local' | 'browser_local';
  toastMessage: string | null;

  // First-person interior navigation (Stage 1 & Stage 2 Cinematic Enter/Exit)
  firstPersonMode: boolean;
  fpWalkMode: boolean;
  fpPlayerPose: { position: Vec3; yaw: number };
  fpCrosshairTarget: { id: string; kind: 'zone' | 'hatch'; label: string } | null;
  fpHeldZoneId: string | null;

  cinematicPhase: 'idle' | 'entering' | 'exiting';
  cinematicProgress: number;
  cinematicHatchId: string | null;
  cinematicSkipNonce: number;
  cinematicFadeOpacity: number;
  audioMuted: boolean;

  // Stage 3 Engineering Simulation & Preliminary Checks
  activeSimTool: SimToolId | null;
  crewDayHour: number;
  crewDayPlaying: boolean;
  spofHighlightHatchIds: string[];
  breakTestFocusHatchId: string | null;
  breakTestShowSweep: boolean;
  breakTestPreviewFix: BreakTestFixCandidate | null;
  commandPaletteOpen: boolean;
  workflowGuideDismissed: boolean;
  blueprintModalOpen: boolean;
  customZoneModalOpen: boolean;
  customZoneDraft: CustomZoneDraft;
  emergencyDrill: EmergencyDrillState;
  bodyClearanceConfig: { active: boolean; widthM: number; depthM: number; heightM: number };

  // Navigation & Mission
  setScreen: (screen: AppScreen) => void;
  setMission: (mission: MissionConfig) => void;
  updateMissionLive: (
    patch: Partial<
      Pick<MissionConfig, 'crewSize' | 'missionDays' | 'habitatShape' | 'requiredZones'>
    >
  ) => void;
  generateVariants: (mission?: MissionConfig) => Promise<void>;
  loadSampleDemo: () => void;
  selectGeneratedLayout: (layout: HabitatLayout) => void;

  // First-person & cinematic actions
  enterHabitat: (spawnPos?: Vec3) => void;
  exitHabitat: () => void;
  startCinematicEnter: (hatchId?: string) => void;
  startCinematicExit: () => void;
  skipCinematic: () => void;
  setCinematicProgress: (progress: number) => void;
  setCinematicFadeOpacity: (opacity: number) => void;
  finishCinematicEnter: () => void;
  finishCinematicExit: () => void;
  toggleAudioMuted: () => void;
  toggleFpWalkMode: () => void;
  setFpPlayerPose: (pose: { position: Vec3; yaw: number }) => void;
  setFpCrosshairTarget: (target: { id: string; kind: 'zone' | 'hatch'; label: string } | null) => void;
  setFpHeldZoneId: (id: string | null) => void;

  // Stage 3 actions
  setActiveSimTool: (tool: SimToolId | null) => void;
  stopAllSimulations: () => void;
  setCrewDayHour: (hour: number) => void;
  setCrewDayPlaying: (playing: boolean) => void;
  setSpofHighlightHatchIds: (ids: string[]) => void;
  setBreakTestFocusHatchId: (id: string | null) => void;
  setBreakTestShowSweep: (show: boolean) => void;
  setBreakTestPreviewFix: (fix: BreakTestFixCandidate | null) => void;
  acceptBreakTestFix: () => void;
  rejectBreakTestFix: () => void;
  unblockAllHatches: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  dismissWorkflowGuide: () => void;
  setBlueprintModalOpen: (open: boolean) => void;
  setCustomZoneModalOpen: (open: boolean) => void;
  setCustomZoneDraft: (draft: CustomZoneDraft) => void;
  startEmergencyDrill: (blockedModuleId: string) => void;
  toggleDrillRoute: () => void;
  completeEmergencyDrill: (sec: number) => void;
  stopEmergencyDrill: () => void;
  setBodyClearanceConfig: (cfg: { active: boolean; widthM: number; depthM: number; heightM: number }) => void;

  // Selection & View
  selectItem: (id: string | null, kind: 'zone' | 'module' | 'hatch' | null) => void;
  selectZones: (ids: string[]) => void;
  toggleZoneSelection: (id: string) => void;
  setHoveredId: (id: string | null) => void;
  setDragPaletteZoneType: (type: ZoneType | null) => void;
  setViewMode: (mode: ViewMode) => void;
  setEditorTool: (tool: EditorTool) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  focusPosition: (position: Vec3, selectIds?: string[]) => void;

  // Toggles
  toggleSnap: () => void;
  toggleGrid: () => void;
  toggleLabels: () => void;
  toggleMeasurements: () => void;
  toggleAstronaut: () => void;
  setCameraFov: (fov: number) => void;
  toggleCutawayView: () => void;
  toggleExplodedView: () => void;
  toggleNoiseHeatmap: () => void;
  toggleEmergencyMode: () => void;
  toggleReduceMotion: () => void;
  toggleZoneVisibility: (type: ZoneType) => void;

  // Direct Layout Editing (Bidirectional 2D/3D)
  pushHistorySnapshot: () => void;
  updateZone: (zoneId: string, patch: Partial<HabitatZone>, recordHistory?: boolean) => void;
  updateModule: (moduleId: string, patch: Partial<HabitatModule>, recordHistory?: boolean) => void;
  moveModule: (moduleId: string, position: Vec3, recordHistory?: boolean) => void;
  moveZone: (zoneId: string, position: Vec3, moduleId?: string, recordHistory?: boolean) => void;
  moveZonesBatch: (
    updates: { id: string; position: Vec3; moduleId?: string }[],
    recordHistory?: boolean
  ) => void;
  nudgeSelectedZones: (dx: number, dz: number) => void;
  rotateSelectedZones: (ids?: string[]) => void;
  addZone: (type: ZoneType, moduleId?: string, position?: Vec3) => void;
  addCustomZone: (opts: {
    name: string;
    type?: ZoneType;
    color?: string;
    noiseClass?: NoiseClass;
    dimensions?: Vec3;
    moduleId?: string;
    position?: Vec3;
  }) => void;
  deleteZone: (zoneId: string) => void;
  deleteZones: (zoneIds?: string[]) => void;
  duplicateZones: (zoneIds?: string[]) => void;
  copySelectedZones: () => void;
  pasteClipboardZones: (centerXZ?: [number, number]) => void;
  toggleZonesLock: (zoneIds?: string[], forceLock?: boolean) => void;
  swapZones: (zoneAId: string, zoneBId: string) => void;
  applyStarterTemplate: (templateId: StarterTemplateMeta['id']) => void;
  applyImportedBlueprintLayout: (nextLayout: HabitatLayout, message?: string) => void;
  addModule: (shape: HabitatModule['shape']) => void;
  addModuleAt: (opts: {
    shape?: HabitatModule['shape'];
    name?: string;
    position: Vec3;
    length: number;
    radius: number;
    rotationY?: number;
  }) => void;
  deleteModule: (moduleId: string) => void;
  connectModules: (modAId: string, modBId: string) => void;
  updateHatch: (
    hatchId: string,
    patch: Partial<HabitatHatch>,
    recordHistory?: boolean
  ) => void;
  toggleHatchBlocked: (hatchId: string) => void;
  toggleHatchExit: (hatchId: string) => void;
  undo: () => void;
  redo: () => void;

  // Optimizer
  runOptimizer: () => void;
  closeOptimizer: () => void;
  setPreviewCandidate: (id: string | null) => void;
  acceptOptimization: (candidateId: string) => void;

  // Persistence & Compare
  saveAutosaveDraft: () => void;
  loadSavedLayouts: () => Promise<void>;
  saveCurrentLayout: (customName?: string) => Promise<SavedLayoutRecord>;
  loadSavedIntoEditor: (record: SavedLayoutRecord) => void;
  deleteSavedLayout: (id: string) => Promise<void>;
  toggleCompareId: (id: string) => void;
  importLayoutJson: (jsonText: string) => { ok: boolean; error?: string };
  clearToast: () => void;
}

function findNearestModuleForPoint(modules: HabitatModule[], point: Vec3, fallbackId: string): string {
  let bestId = fallbackId;
  let bestDist = Infinity;
  for (const mod of modules) {
    if (mod.shape === 'docking_port' || mod.shape === 'life_support') continue;
    const dx = point[0] - mod.position[0];
    const dz = point[2] - mod.position[2];
    const d = Math.hypot(dx, dz);
    const reach = Math.max(mod.length / 2, mod.radius) + 0.6;
    if (d <= reach && d < bestDist) {
      bestDist = d;
      bestId = mod.id;
    }
  }
  return bestId;
}

export function resolveCinematicTarget(layout: HabitatLayout, hatchId?: string | null): {
  hatch: HabitatHatch | null;
  outwardDir: Vec3;
  spawnPos: Vec3;
  spawnYaw: number;
} {
  const hatch =
    (hatchId ? layout.hatches.find((h) => h.id === hatchId) : null) ||
    layout.hatches.find((h) => h.id === 'hatch-exit-port' && !h.blocked) ||
    layout.hatches.find((h) => h.isExit && !h.blocked) ||
    layout.hatches[0] ||
    null;

  const targetMod =
    layout.modules.find((m) => m.shape === 'node') ||
    layout.modules.find((m) => m.shape === 'cylinder') ||
    layout.modules[0];

  const spawnPos: Vec3 = targetMod ? [...targetMod.position] : [0, 0, 0];

  let outX = 0;
  let outZ = -1;
  if (hatch) {
    const parentMod = layout.modules.find((m) => m.id === hatch.moduleAId);
    if (parentMod) {
      const dx = hatch.position[0] - parentMod.position[0];
      const dz = hatch.position[2] - parentMod.position[2];
      const dLen = Math.hypot(dx, dz);
      if (dLen > 0.05) {
        if (Math.abs(dz) >= Math.abs(dx)) {
          outX = 0;
          outZ = Math.sign(dz) || -1;
        } else {
          outX = Math.sign(dx) || -1;
          outZ = 0;
        }
      }
    }
  }

  const inX = -outX;
  const inZ = -outZ;
  const spawnYaw = Number(Math.atan2(-inX, -inZ).toFixed(4));

  return {
    hatch,
    outwardDir: [outX, 0, outZ],
    spawnPos,
    spawnYaw,
  };
}

export const useHabiForgeStore = create<HabiForgeState>((set, get) => ({
  activeScreen: 'landing',
  mission: DEFAULT_SAMPLE_MISSION,
  generatedVariants: initialVariants,
  layout: initialLayout,
  validation: initialValidation,
  history: [],
  future: [],

  selectedId: null,
  selectedKind: null,
  selectedZoneIds: [],
  hoveredId: null,
  clipboardZones: [],
  dragPaletteZoneType: null,
  lastAutosavedAt: restoredDraft?.savedAt || null,

  viewMode: 'split',
  editorTool: 'select',
  cameraPreset: 'perspective',
  cameraPresetNonce: 0,
  cameraFocusTarget: null,

  snapEnabled: true,
  showGrid: true,
  showLabels: true,
  showMeasurements: false,
  showAstronaut: true,
  cameraFov: 70,
  cutawayView: false,
  explodedView: false,
  noiseHeatmap: false,
  emergencyMode: false,
  reduceMotion: Boolean(prefersReducedMotion),
  flyInTrigger: 1,

  hiddenZoneTypes: ALL_ZONE_TYPES.reduce(
    (acc, t) => ({ ...acc, [t]: false }),
    {} as Record<ZoneType, boolean>
  ),

  optimizerOpen: false,
  optimizationCandidates: [],
  previewCandidateId: null,
  scoreAnimation: null,

  savedLayouts: initialVariants.map((v) => ({
    id: v.layout.id,
    name: v.layout.name,
    layout: v.layout,
    validation: v.validation,
    savedAt: v.layout.createdAt,
    storageSource: 'browser_local',
  })),
  compareIds: initialVariants.slice(0, 2).map((v) => v.layout.id),
  storageStatus: 'server_local',
  toastMessage: null,

  firstPersonMode: false,
  fpWalkMode: false,
  fpPlayerPose: { position: [0, 0, 0], yaw: Math.PI },
  fpCrosshairTarget: null,
  fpHeldZoneId: null,

  cinematicPhase: 'idle',
  cinematicProgress: 0,
  cinematicHatchId: null,
  cinematicSkipNonce: 0,
  cinematicFadeOpacity: 0,
  audioMuted: false,

  activeSimTool: null,
  crewDayHour: 9.0,
  crewDayPlaying: false,
  spofHighlightHatchIds: [],
  breakTestFocusHatchId: null,
  breakTestShowSweep: false,
  breakTestPreviewFix: null,
  commandPaletteOpen: false,
  workflowGuideDismissed: false,
  blueprintModalOpen: false,
  customZoneModalOpen: false,
  customZoneDraft: {
    name: 'Hydroponics Bay',
    type: 'work',
    color: '#6BB89C',
    noiseClass: 'moderate',
    dimensions: [2.2, 1.8, 1.3],
  },
  emergencyDrill: {
    active: false,
    blockedModuleId: '',
    blockedModuleName: '',
    blockedHatchIds: [],
    targetExitHatchId: null,
    targetExitLabel: '',
    routePoints: [],
    showRoute: false,
    startedAtMs: 0,
    completedSec: null,
  },
  bodyClearanceConfig: { active: false, widthM: 0.62, depthM: 0.48, heightM: 1.78 },

  setScreen: (screen) =>
    set({
      activeScreen: screen,
      firstPersonMode: false,
      cinematicPhase: 'idle',
      cinematicProgress: 0,
      cinematicFadeOpacity: 0,
      fpHeldZoneId: null,
      crewDayPlaying: false,
    }),

  enterHabitat: (spawnPos) => {
    const s = get();
    const target = resolveCinematicTarget(s.layout);
    const pos: Vec3 = spawnPos || target.spawnPos;
    set({
      viewMode: s.viewMode === '2d' ? 'split' : s.viewMode,
      firstPersonMode: true,
      cinematicPhase: 'idle',
      cinematicFadeOpacity: 0,
      fpPlayerPose: { position: pos, yaw: target.spawnYaw },
      fpCrosshairTarget: null,
      fpHeldZoneId: null,
    });
  },

  exitHabitat: () =>
    set((s) => ({
      firstPersonMode: false,
      cinematicPhase: 'idle',
      cinematicFadeOpacity: 0,
      fpCrosshairTarget: null,
      fpHeldZoneId: null,
      emergencyDrill: s.emergencyDrill.active
        ? { ...s.emergencyDrill, active: false }
        : s.emergencyDrill,
    })),

  startCinematicEnter: (hatchId) => {
    const s = get();
    if (s.cinematicPhase !== 'idle') return;
    const target = resolveCinematicTarget(s.layout, hatchId);
    set({
      viewMode: s.viewMode === '2d' ? 'split' : s.viewMode,
      cinematicPhase: 'entering',
      cinematicProgress: 0,
      cinematicHatchId: target.hatch?.id || null,
      cinematicFadeOpacity: 0,
      selectedId: null,
      selectedKind: null,
      hoveredId: null,
      optimizerOpen: false,
      previewCandidateId: null,
      activeSimTool: null,
      noiseHeatmap: false,
      emergencyMode: false,
      crewDayPlaying: false,
      spofHighlightHatchIds: [],
      bodyClearanceConfig: { ...s.bodyClearanceConfig, active: false },
      fpPlayerPose: { position: target.spawnPos, yaw: target.spawnYaw },
      fpCrosshairTarget: null,
      fpHeldZoneId: null,
    });
  },

  startCinematicExit: () => {
    const s = get();
    if (s.cinematicPhase !== 'idle') return;
    const target = resolveCinematicTarget(s.layout, s.cinematicHatchId);
    set({
      cinematicPhase: 'exiting',
      cinematicProgress: 0,
      cinematicHatchId: target.hatch?.id || s.cinematicHatchId,
      cinematicFadeOpacity: 0,
      fpCrosshairTarget: null,
      fpHeldZoneId: null,
    });
  },

  skipCinematic: () =>
    set((s) => ({
      cinematicSkipNonce: s.cinematicSkipNonce + 1,
    })),

  setCinematicProgress: (cinematicProgress) => set({ cinematicProgress }),
  setCinematicFadeOpacity: (cinematicFadeOpacity) => set({ cinematicFadeOpacity }),

  finishCinematicEnter: () =>
    set((s) => {
      const target = resolveCinematicTarget(s.layout, s.cinematicHatchId);
      return {
        cinematicPhase: 'idle',
        cinematicProgress: 1,
        cinematicFadeOpacity: 0,
        firstPersonMode: true,
        fpPlayerPose: { position: target.spawnPos, yaw: target.spawnYaw },
        fpCrosshairTarget: null,
        fpHeldZoneId: null,
      };
    }),

  finishCinematicExit: () =>
    set((s) => ({
      cinematicPhase: 'idle',
      cinematicProgress: 1,
      cinematicFadeOpacity: 0,
      firstPersonMode: false,
      fpCrosshairTarget: null,
      fpHeldZoneId: null,
      emergencyDrill: s.emergencyDrill.active
        ? { ...s.emergencyDrill, active: false }
        : s.emergencyDrill,
    })),

  toggleAudioMuted: () => set((s) => ({ audioMuted: !s.audioMuted })),
  toggleFpWalkMode: () => set((s) => ({ fpWalkMode: !s.fpWalkMode })),
  setFpPlayerPose: (fpPlayerPose) => set({ fpPlayerPose }),
  setFpCrosshairTarget: (fpCrosshairTarget) => set({ fpCrosshairTarget }),
  setFpHeldZoneId: (fpHeldZoneId) => set({ fpHeldZoneId }),

  setActiveSimTool: (tool) =>
    set((s) => ({
      activeSimTool: tool,
      noiseHeatmap: false,
      emergencyMode: false,
      optimizerOpen: false,
      previewCandidateId: null,
      crewDayPlaying: tool === 'crew_day' ? s.crewDayPlaying : false,
      spofHighlightHatchIds: tool === 'break_test' ? s.spofHighlightHatchIds : [],
      breakTestFocusHatchId: tool === 'break_test' ? s.breakTestFocusHatchId : null,
      breakTestShowSweep: tool === 'break_test' ? s.breakTestShowSweep : false,
      breakTestPreviewFix: tool === 'break_test' ? s.breakTestPreviewFix : null,
      cutawayView: tool === 'break_test' && !s.firstPersonMode ? true : s.cutawayView,
      bodyClearanceConfig: {
        ...s.bodyClearanceConfig,
        active: tool === 'body_clearance',
      },
      emergencyDrill:
        tool !== 'emergency_drill' && s.emergencyDrill.active
          ? { ...s.emergencyDrill, active: false }
          : s.emergencyDrill,
      firstPersonMode:
        tool !== 'emergency_drill' && s.emergencyDrill.active ? false : s.firstPersonMode,
    })),

  stopAllSimulations: () =>
    set((s) => ({
      activeSimTool: null,
      noiseHeatmap: false,
      emergencyMode: false,
      crewDayPlaying: false,
      spofHighlightHatchIds: [],
      breakTestFocusHatchId: null,
      breakTestShowSweep: false,
      breakTestPreviewFix: null,
      bodyClearanceConfig: {
        ...s.bodyClearanceConfig,
        active: false,
      },
      emergencyDrill: s.emergencyDrill.active
        ? { ...s.emergencyDrill, active: false }
        : s.emergencyDrill,
      firstPersonMode: s.emergencyDrill.active ? false : s.firstPersonMode,
      optimizerOpen: false,
      previewCandidateId: null,
    })),

  setCrewDayHour: (hour) => set({ crewDayHour: ((hour % 24) + 24) % 24 }),
  setCrewDayPlaying: (crewDayPlaying) => set({ crewDayPlaying }),
  setSpofHighlightHatchIds: (spofHighlightHatchIds) => set({ spofHighlightHatchIds }),
  setBreakTestFocusHatchId: (breakTestFocusHatchId) =>
    set({ breakTestFocusHatchId, breakTestPreviewFix: null }),
  setBreakTestShowSweep: (breakTestShowSweep) => set({ breakTestShowSweep }),
  setBreakTestPreviewFix: (breakTestPreviewFix) => set({ breakTestPreviewFix }),
  acceptBreakTestFix: () => {
    const s = get();
    const fix = s.breakTestPreviewFix;
    if (!fix) return;
    const prevScore = s.validation.totalScore;
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(fix.proposedLayout);
    nextLayout.version = (s.layout.version || 1) + 1;
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      breakTestPreviewFix: null,
      breakTestFocusHatchId: null,
      scoreAnimation: {
        from: prevScore,
        to: validation.totalScore,
        nonce: Date.now(),
      },
      toastMessage: `Applied fix: ${fix.title} (SPOFs remaining: ${fix.hatchSweepAfterFix.spofCount}).`,
    });
  },
  rejectBreakTestFix: () => set({ breakTestPreviewFix: null }),
  unblockAllHatches: () => {
    const s = get();
    if (!s.layout.hatches.some((h) => h.blocked)) return;
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    nextLayout.hatches = nextLayout.hatches.map((h) => ({ ...h, blocked: false }));
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      breakTestFocusHatchId: null,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  dismissWorkflowGuide: () => set({ workflowGuideDismissed: true }),
  setBlueprintModalOpen: (blueprintModalOpen) => set({ blueprintModalOpen }),
  setCustomZoneModalOpen: (customZoneModalOpen) => set({ customZoneModalOpen }),
  setCustomZoneDraft: (customZoneDraft) => set({ customZoneDraft }),

  startEmergencyDrill: (blockedModuleId) => {
    const s = get();
    const drill = prepareEmergencyDrill(s.layout, blockedModuleId);
    set({
      activeSimTool: 'emergency_drill',
      noiseHeatmap: false,
      emergencyMode: false,
      optimizerOpen: false,
      previewCandidateId: null,
      crewDayPlaying: false,
      spofHighlightHatchIds: [],
      bodyClearanceConfig: {
        ...s.bodyClearanceConfig,
        active: false,
      },
      viewMode: s.viewMode === '2d' ? 'split' : s.viewMode,
      firstPersonMode: true,
      fpPlayerPose: { position: drill.spawnPos, yaw: 0 },
      fpCrosshairTarget: null,
      fpHeldZoneId: null,
      emergencyDrill: {
        active: true,
        blockedModuleId: drill.blockedModuleId,
        blockedModuleName: drill.blockedModuleName,
        blockedHatchIds: drill.blockedHatchIds,
        targetExitHatchId: drill.targetExitHatchId,
        targetExitLabel: drill.targetExitLabel,
        routePoints: drill.routePoints,
        showRoute: false,
        startedAtMs: Date.now(),
        completedSec: null,
      },
    });
  },
  toggleDrillRoute: () =>
    set((s) => ({
      emergencyDrill: {
        ...s.emergencyDrill,
        showRoute: !s.emergencyDrill.showRoute,
      },
    })),
  completeEmergencyDrill: (sec) =>
    set((s) => ({
      emergencyDrill: {
        ...s.emergencyDrill,
        completedSec: s.emergencyDrill.completedSec ?? sec,
      },
    })),
  stopEmergencyDrill: () =>
    set((s) => ({
      activeSimTool: null,
      firstPersonMode: false,
      emergencyDrill: {
        ...s.emergencyDrill,
        active: false,
      },
    })),
  setBodyClearanceConfig: (bodyClearanceConfig) => set({ bodyClearanceConfig }),

  setMission: (mission) => set({ mission }),

  updateMissionLive: (patch) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextRequired = patch.requiredZones
      ? Array.from(new Set(patch.requiredZones))
      : s.layout.mission.requiredZones;
    const nextMission: MissionConfig = {
      ...s.layout.mission,
      crewSize:
        patch.crewSize !== undefined
          ? Math.max(1, Math.min(16, Math.round(patch.crewSize)))
          : s.layout.mission.crewSize,
      missionDays:
        patch.missionDays !== undefined
          ? Math.max(1, Math.min(1500, Math.round(patch.missionDays)))
          : s.layout.mission.missionDays,
      habitatShape: patch.habitatShape ?? s.layout.mission.habitatShape,
      requiredZones: nextRequired,
    };
    const nextLayout: HabitatLayout = {
      ...cloneLayout(s.layout),
      mission: nextMission,
      updatedAt: new Date().toISOString(),
    };
    const validation = validateHabitatLayout(nextLayout);
    set({
      mission: nextMission,
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  generateVariants: async (missionOverride) => {
    const mission = missionOverride || get().mission;
    try {
      const resp = await fetch('/api/habitats/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mission),
      });
      if (resp.ok) {
        const data = await resp.json();
        set({
          mission: data.mission,
          generatedVariants: data.variants,
          activeScreen: 'generate',
        });
        return;
      }
    } catch {
      // Fallback to client-side deterministic engine if offline
    }
    const variants = generateThreeLayouts(mission).map((layout) => ({
      layout,
      validation: validateHabitatLayout(layout),
    }));
    set({ mission, generatedVariants: variants, activeScreen: 'generate' });
  },

  loadSampleDemo: () => {
    const s = get();
    const variants = generateThreeLayouts(DEFAULT_SAMPLE_MISSION).map((layout) => ({
      layout,
      validation: validateHabitatLayout(layout),
    }));
    const comfort = variants[1];
    set({
      mission: DEFAULT_SAMPLE_MISSION,
      generatedVariants: variants,
      layout: comfort.layout,
      validation: comfort.validation,
      history: [],
      future: [],
      selectedId: null,
      selectedKind: null,
      selectedZoneIds: [],
      optimizerOpen: false,
      optimizationCandidates: [],
      previewCandidateId: null,
      activeSimTool: null,
      noiseHeatmap: false,
      emergencyMode: false,
      crewDayPlaying: false,
      spofHighlightHatchIds: [],
      breakTestFocusHatchId: null,
      breakTestShowSweep: false,
      breakTestPreviewFix: null,
      bodyClearanceConfig: { ...s.bodyClearanceConfig, active: false },
      emergencyDrill: s.emergencyDrill.active
        ? { ...s.emergencyDrill, active: false }
        : s.emergencyDrill,
      firstPersonMode: false,
      activeScreen: 'editor',
      flyInTrigger: s.flyInTrigger + 1,
      toastMessage: 'Loaded 4-crew 180-day Orbital Outpost sample layout.',
    });
  },

  selectGeneratedLayout: (layout) => {
    const clean = sanitizeLayoutZones(layout);
    const validation = validateHabitatLayout(clean);
    set({
      mission: clean.mission,
      layout: clean,
      validation,
      history: [],
      future: [],
      selectedId: null,
      selectedKind: null,
      selectedZoneIds: [],
      optimizerOpen: false,
      optimizationCandidates: [],
      previewCandidateId: null,
      activeSimTool: null,
      noiseHeatmap: false,
      emergencyMode: false,
      crewDayPlaying: false,
      spofHighlightHatchIds: [],
      breakTestFocusHatchId: null,
      breakTestShowSweep: false,
      breakTestPreviewFix: null,
      activeScreen: 'editor',
      flyInTrigger: get().flyInTrigger + 1,
    });
  },

  selectItem: (id, kind) =>
    set({
      selectedId: id,
      selectedKind: kind,
      selectedZoneIds: kind === 'zone' && id ? [id] : [],
    }),

  selectZones: (ids) =>
    set((s) => {
      const validIds = ids.filter((id) => s.layout.zones.some((z) => z.id === id));
      return {
        selectedZoneIds: validIds,
        selectedId: validIds[0] || null,
        selectedKind: validIds.length > 0 ? 'zone' : null,
      };
    }),

  toggleZoneSelection: (id) =>
    set((s) => {
      const exists = s.selectedZoneIds.includes(id);
      const next = exists
        ? s.selectedZoneIds.filter((zid) => zid !== id)
        : [...s.selectedZoneIds, id];
      return {
        selectedZoneIds: next,
        selectedId: next[0] || null,
        selectedKind: next.length > 0 ? 'zone' : null,
      };
    }),

  setHoveredId: (id) => set({ hoveredId: id }),
  setDragPaletteZoneType: (dragPaletteZoneType) => set({ dragPaletteZoneType }),
  setViewMode: (viewMode) => set({ viewMode }),
  setEditorTool: (editorTool) => set({ editorTool }),
  setCameraPreset: (cameraPreset) =>
    set((s) => ({ cameraPreset, cameraPresetNonce: s.cameraPresetNonce + 1 })),

  focusPosition: (position, selectIds) =>
    set((s) => {
      const validZoneIds = (selectIds || []).filter((id) =>
        s.layout.zones.some((z) => z.id === id)
      );
      const targetId = selectIds && selectIds.length > 0 ? selectIds[0] : s.selectedId;
      const isZone = validZoneIds.length > 0;
      return {
        cameraFocusTarget: { position, nonce: Date.now() },
        selectedId: targetId,
        selectedKind: isZone ? 'zone' : s.selectedKind,
        selectedZoneIds: isZone ? validZoneIds : s.selectedZoneIds,
        cutawayView: !s.firstPersonMode && isZone ? true : s.cutawayView,
      };
    }),

  toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  toggleLabels: () => set((s) => ({ showLabels: !s.showLabels })),
  toggleMeasurements: () => set((s) => ({ showMeasurements: !s.showMeasurements })),
  toggleAstronaut: () => set((s) => ({ showAstronaut: !s.showAstronaut })),
  setCameraFov: (fov) =>
    set({ cameraFov: Math.max(40, Math.min(95, Math.round(fov))) }),
  toggleCutawayView: () => set((s) => ({ cutawayView: !s.cutawayView })),
  toggleExplodedView: () => set((s) => ({ explodedView: !s.explodedView })),
  toggleNoiseHeatmap: () =>
    set((s) => {
      const next = !s.noiseHeatmap;
      return {
        noiseHeatmap: next,
        emergencyMode: false,
        activeSimTool: null,
        crewDayPlaying: false,
        spofHighlightHatchIds: [],
        bodyClearanceConfig: { ...s.bodyClearanceConfig, active: false },
        emergencyDrill: s.emergencyDrill.active
          ? { ...s.emergencyDrill, active: false }
          : s.emergencyDrill,
        firstPersonMode: s.emergencyDrill.active ? false : s.firstPersonMode,
        optimizerOpen: false,
        previewCandidateId: null,
      };
    }),
  toggleEmergencyMode: () =>
    set((s) => {
      const next = !s.emergencyMode;
      return {
        emergencyMode: next,
        noiseHeatmap: false,
        activeSimTool: null,
        crewDayPlaying: false,
        spofHighlightHatchIds: [],
        bodyClearanceConfig: { ...s.bodyClearanceConfig, active: false },
        emergencyDrill: s.emergencyDrill.active
          ? { ...s.emergencyDrill, active: false }
          : s.emergencyDrill,
        firstPersonMode: s.emergencyDrill.active ? false : s.firstPersonMode,
        optimizerOpen: false,
        previewCandidateId: null,
      };
    }),
  toggleReduceMotion: () => set((s) => ({ reduceMotion: !s.reduceMotion })),
  toggleZoneVisibility: (type) =>
    set((s) => ({
      hiddenZoneTypes: {
        ...s.hiddenZoneTypes,
        [type]: !s.hiddenZoneTypes[type],
      },
    })),

  pushHistorySnapshot: () => {
    const s = get();
    set({
      history: [...s.history.slice(-24), cloneLayout(s.layout)],
      future: [],
    });
  },

  updateZone: (zoneId, patch, recordHistory = true) => {
    const s = get();
    const idxExisting = s.layout.zones.findIndex((z) => z.id === zoneId);
    if (idxExisting === -1) return;
    const existing = s.layout.zones[idxExisting];

    // Allow toggling `locked` itself, block geometry/property mutations while locked
    const onlyLockChange = Object.keys(patch).length === 1 && 'locked' in patch;
    if (existing.locked && !onlyLockChange) {
      set({ toastMessage: `${existing.name} is locked. Unlock it to edit.` });
      return;
    }

    const prevSnapshot = recordHistory ? cloneLayout(s.layout) : null;
    const nextLayout = cloneLayout(s.layout);
    const current = nextLayout.zones[idxExisting];
    const updated: HabitatZone = {
      ...current,
      ...patch,
    };
    if (patch.dimensions) {
      updated.volume = Number(
        (patch.dimensions[0] * patch.dimensions[1] * patch.dimensions[2]).toFixed(2)
      );
    }
    if (patch.type && !patch.name) {
      updated.name = ZONE_META[patch.type].label;
      updated.noiseClass = ZONE_META[patch.type].noiseClass;
    }
    nextLayout.zones[idxExisting] = updated;
    nextLayout.updatedAt = new Date().toISOString();

    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
      history: prevSnapshot ? [...s.history.slice(-24), prevSnapshot] : s.history,
      future: prevSnapshot ? [] : s.future,
    });
  },

  updateModule: (moduleId, patch, recordHistory = true) => {
    const s = get();
    const prevSnapshot = recordHistory ? cloneLayout(s.layout) : null;
    const nextLayout = cloneLayout(s.layout);
    const idx = nextLayout.modules.findIndex((m) => m.id === moduleId);
    if (idx === -1) return;

    const current = nextLayout.modules[idx];
    const nextRadius =
      patch.radius !== undefined
        ? Math.max(1.2, Math.min(4.5, Number(patch.radius.toFixed(3))))
        : current.radius;
    const nextLength =
      patch.length !== undefined
        ? Math.max(2.0, Math.min(16.0, Number(patch.length.toFixed(2))))
        : current.length;
    const nextPosition: Vec3 = patch.position
      ? [
          Number((Number.isFinite(patch.position[0]) ? patch.position[0] : 0).toFixed(2)),
          Number((Number.isFinite(patch.position[1]) ? patch.position[1] : 0).toFixed(2)),
          Number((Number.isFinite(patch.position[2]) ? patch.position[2] : 0).toFixed(2)),
        ]
      : current.position;
    const nextRotation: Vec3 = patch.rotation
      ? [
          Number((patch.rotation[0] || 0).toFixed(3)),
          Number((patch.rotation[1] || 0).toFixed(3)),
          Number((patch.rotation[2] || 0).toFixed(3)),
        ]
      : current.rotation;

    nextLayout.modules[idx] = {
      ...current,
      ...patch,
      position: nextPosition,
      rotation: nextRotation,
      radius: nextRadius,
      length: nextLength,
    };
    nextLayout.updatedAt = new Date().toISOString();

    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      history: prevSnapshot ? [...s.history.slice(-24), prevSnapshot] : s.history,
      future: prevSnapshot ? [] : s.future,
    });
  },

  moveModule: (moduleId, position, recordHistory = false) => {
    const s = get();
    const idx = s.layout.modules.findIndex((m) => m.id === moduleId);
    if (idx === -1) return;

    const prevSnapshot = recordHistory ? cloneLayout(s.layout) : null;
    const nextLayout = cloneLayout(s.layout);
    const mod = nextLayout.modules[idx];
    const snap = s.snapEnabled ? 0.25 : 0.05;
    const nextPos: Vec3 = [
      Number((Math.round(position[0] / snap) * snap).toFixed(2)),
      Number((position[1] ?? mod.position[1]).toFixed(2)),
      Number((Math.round(position[2] / snap) * snap).toFixed(2)),
    ];
    const dx = nextPos[0] - mod.position[0];
    const dy = nextPos[1] - mod.position[1];
    const dz = nextPos[2] - mod.position[2];

    if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4 && Math.abs(dz) < 1e-4) return;

    nextLayout.modules[idx] = { ...mod, position: nextPos };

    // Keep child zones inside the moved module aligned seamlessly
    nextLayout.zones = nextLayout.zones.map((z) =>
      z.moduleId === moduleId
        ? {
            ...z,
            position: [
              Number((z.position[0] + dx).toFixed(2)),
              Number((z.position[1] + dy).toFixed(2)),
              Number((z.position[2] + dz).toFixed(2)),
            ],
          }
        : z
    );

    // Keep attached hatches synced: single-module hatches translate with module; shared hatches stay at midpoint
    nextLayout.hatches = nextLayout.hatches.map((h) => {
      if (h.moduleAId === moduleId && !h.moduleBId) {
        return {
          ...h,
          position: [
            Number((h.position[0] + dx).toFixed(2)),
            Number((h.position[1] + dy).toFixed(2)),
            Number((h.position[2] + dz).toFixed(2)),
          ],
        };
      }
      if (h.moduleAId === moduleId || h.moduleBId === moduleId) {
        const mA = nextLayout.modules.find((m) => m.id === h.moduleAId);
        const mB = h.moduleBId ? nextLayout.modules.find((m) => m.id === h.moduleBId) : null;
        if (mA && mB) {
          return {
            ...h,
            position: [
              Number(((mA.position[0] + mB.position[0]) * 0.5).toFixed(2)),
              Number(((mA.position[1] + mB.position[1]) * 0.5).toFixed(2)),
              Number(((mA.position[2] + mB.position[2]) * 0.5).toFixed(2)),
            ],
          };
        }
      }
      return h;
    });

    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      history: prevSnapshot ? [...s.history.slice(-24), prevSnapshot] : s.history,
      future: prevSnapshot ? [] : s.future,
    });
  },

  moveZone: (zoneId, position, moduleId, recordHistory = false) => {
    const s = get();
    const idx = s.layout.zones.findIndex((z) => z.id === zoneId);
    if (idx === -1) return;
    if (s.layout.zones[idx].locked) return;

    const prevSnapshot = recordHistory ? cloneLayout(s.layout) : null;
    const nextLayout = cloneLayout(s.layout);

    const snap = s.snapEnabled ? 0.25 : 0.05;
    const snappedPos: Vec3 = [
      Number((Math.round(position[0] / snap) * snap).toFixed(2)),
      Number((Math.round(position[1] / snap) * snap).toFixed(2)),
      Number((Math.round(position[2] / snap) * snap).toFixed(2)),
    ];

    const resolvedModId =
      moduleId ||
      findNearestModuleForPoint(
        nextLayout.modules,
        snappedPos,
        nextLayout.zones[idx].moduleId
      );

    nextLayout.zones[idx] = {
      ...nextLayout.zones[idx],
      position: snappedPos,
      moduleId: resolvedModId,
    };
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);

    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
      history: prevSnapshot ? [...s.history.slice(-24), prevSnapshot] : s.history,
      future: prevSnapshot ? [] : s.future,
    });
  },

  moveZonesBatch: (updates, recordHistory = false) => {
    const s = get();
    if (updates.length === 0) return;
    const prevSnapshot = recordHistory ? cloneLayout(s.layout) : null;
    const nextLayout = cloneLayout(s.layout);
    const updateMap = new Map(updates.map((u) => [u.id, u]));
    let changed = false;

    nextLayout.zones = nextLayout.zones.map((z) => {
      const upd = updateMap.get(z.id);
      if (!upd || z.locked) return z;
      changed = true;
      const pos: Vec3 = [
        Number(upd.position[0].toFixed(2)),
        Number(upd.position[1].toFixed(2)),
        Number(upd.position[2].toFixed(2)),
      ];
      const modId =
        upd.moduleId ||
        findNearestModuleForPoint(nextLayout.modules, pos, z.moduleId);
      return {
        ...z,
        position: pos,
        moduleId: modId,
      };
    });

    if (!changed) return;
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
      history: prevSnapshot ? [...s.history.slice(-24), prevSnapshot] : s.history,
      future: prevSnapshot ? [] : s.future,
    });
  },

  nudgeSelectedZones: (dx, dz) => {
    const s = get();
    const targetIds =
      s.selectedZoneIds.length > 0
        ? s.selectedZoneIds
        : s.selectedKind === 'zone' && s.selectedId
        ? [s.selectedId]
        : [];
    if (targetIds.length === 0) return;

    const unlocked = s.layout.zones.filter((z) => targetIds.includes(z.id) && !z.locked);
    if (unlocked.length === 0) {
      set({ toastMessage: 'Selected zone is locked. Unlock to nudge.' });
      return;
    }

    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const unlockedIds = new Set(unlocked.map((z) => z.id));

    nextLayout.zones = nextLayout.zones.map((z) => {
      if (!unlockedIds.has(z.id)) return z;
      const nextPos: Vec3 = [
        Number((z.position[0] + dx).toFixed(2)),
        z.position[1],
        Number((z.position[2] + dz).toFixed(2)),
      ];
      return {
        ...z,
        position: nextPos,
        moduleId: findNearestModuleForPoint(nextLayout.modules, nextPos, z.moduleId),
      };
    });

    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  rotateSelectedZones: (ids) => {
    const s = get();
    const targetIds =
      ids && ids.length > 0
        ? ids
        : s.selectedZoneIds.length > 0
        ? s.selectedZoneIds
        : s.selectedKind === 'zone' && s.selectedId
        ? [s.selectedId]
        : [];
    if (targetIds.length === 0) return;

    const unlocked = s.layout.zones.filter((z) => targetIds.includes(z.id) && !z.locked);
    if (unlocked.length === 0) {
      set({ toastMessage: 'Selected zone is locked. Unlock to rotate.' });
      return;
    }

    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const unlockedIds = new Set(unlocked.map((z) => z.id));

    nextLayout.zones = nextLayout.zones.map((z) => {
      if (!unlockedIds.has(z.id)) return z;
      return {
        ...z,
        rotation: [
          0,
          Number((((z.rotation[1] || 0) + Math.PI / 2) % (Math.PI * 2)).toFixed(3)),
          0,
        ],
      };
    });

    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  addZone: (type, moduleId, position) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const preferredMod =
      nextLayout.modules.find((m) => m.id === moduleId) ||
      nextLayout.modules.find((m) => m.shape === 'cylinder') ||
      nextLayout.modules[0];
    if (!preferredMod) return;

    const meta = ZONE_META[type];
    const baseDims: Vec3 = [...meta.defaultDimensions];

    let chosenMod = preferredMod;
    let chosenPos: Vec3 = position || [
      preferredMod.position[0],
      preferredMod.position[1],
      preferredMod.position[2] + preferredMod.radius * 0.55,
    ];
    let chosenDims: Vec3 = [...baseDims];

    if (!position) {
      const candidateMods = [
        preferredMod,
        ...nextLayout.modules.filter(
          (m) =>
            m.id !== preferredMod.id &&
            m.shape !== 'docking_port' &&
            m.shape !== 'life_support'
        ),
      ];

      let placed = false;
      for (const mod of candidateMods) {
        if (placed) break;
        const maxLen = Math.max(0.7, mod.length * 0.34);
        const maxH = Math.max(0.7, mod.radius * 0.68);
        const maxW = Math.max(0.7, mod.radius * 0.5);
        const dims: Vec3 = [
          Number(Math.min(baseDims[0], maxLen).toFixed(2)),
          Number(Math.min(baseDims[1], maxH).toFixed(2)),
          Number(Math.min(baseDims[2], maxW).toFixed(2)),
        ];
        const xSteps =
          mod.shape === 'node'
            ? [-1.05, 1.05]
            : [-mod.length * 0.28, 0, mod.length * 0.28];
        const zOff = mod.shape === 'node' ? 1.0 : mod.radius * 0.56;
        const zSteps = mod.shape === 'node' ? [zOff] : [-zOff, zOff];

        for (const lx of xSteps) {
          if (placed) break;
          for (const lz of zSteps) {
            const worldPos = moduleLocalToWorld([lx, 0, lz], mod).map((n) =>
              Number(n.toFixed(2))
            ) as Vec3;
            const probe: HabitatZone = {
              id: '__probe__',
              name: meta.label,
              type,
              moduleId: mod.id,
              position: worldPos,
              rotation: [0, mod.rotation[1] || 0, 0],
              dimensions: dims,
              volume: Number((dims[0] * dims[1] * dims[2]).toFixed(2)),
              noiseClass: meta.noiseClass,
            };
            const cyl = checkZoneWithinModuleCylinder(
              probe,
              mod,
              HABITAT_RULES.hullWallThicknessM
            );
            if (!cyl.inside) continue;
            const blk = checkCorridorAndHatchBlockage(
              probe,
              mod,
              nextLayout.hatches,
              HABITAT_RULES.minCorridorWidthM
            );
            if (blk.blocksCorridor || blk.blockedHatchIds.length > 0) continue;
            const overlapsAny = nextLayout.zones.some(
              (existing) => zonesOverlap(probe, existing).overlapping
            );
            if (!overlapsAny) {
              chosenMod = mod;
              chosenPos = worldPos;
              chosenDims = dims;
              placed = true;
              break;
            }
          }
        }
      }
    }

    const newZone: HabitatZone = {
      id: uid(`zone-${type}`),
      name: meta.label,
      type,
      moduleId: chosenMod.id,
      position: chosenPos,
      rotation: [0, chosenMod.rotation[1] || 0, 0],
      dimensions: chosenDims,
      volume: Number((chosenDims[0] * chosenDims[1] * chosenDims[2]).toFixed(2)),
      noiseClass: meta.noiseClass,
    };

    nextLayout.zones.push(newZone);
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);

    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      selectedId: newZone.id,
      selectedKind: 'zone',
      selectedZoneIds: [newZone.id],
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  addCustomZone: (opts) => {
    const s = get();
    const cleanName = opts.name.trim() || 'Custom Zone';
    const baseType: ZoneType = opts.type || 'work';
    const meta = ZONE_META[baseType];
    const dims: Vec3 = opts.dimensions
      ? [
          Math.max(0.6, Math.min(8, Number(opts.dimensions[0].toFixed(2)))),
          Math.max(0.6, Math.min(5, Number(opts.dimensions[1].toFixed(2)))),
          Math.max(0.6, Math.min(6, Number(opts.dimensions[2].toFixed(2)))),
        ]
      : [...meta.defaultDimensions];

    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);

    const preferredMod =
      (opts.moduleId && nextLayout.modules.find((m) => m.id === opts.moduleId)) ||
      (opts.position &&
        nextLayout.modules.find(
          (m) => m.id === findNearestModuleForPoint(nextLayout.modules, opts.position!, '')
        )) ||
      nextLayout.modules.find((m) => m.shape === 'cylinder') ||
      nextLayout.modules[0];

    if (!preferredMod) return;

    let chosenMod = preferredMod;
    let chosenPos: Vec3 = opts.position
      ? [
          Number(opts.position[0].toFixed(2)),
          Number(opts.position[1].toFixed(2)),
          Number(opts.position[2].toFixed(2)),
        ]
      : [
          preferredMod.position[0],
          preferredMod.position[1],
          Number((preferredMod.position[2] + preferredMod.radius * 0.55).toFixed(2)),
        ];

    if (!opts.position) {
      const candidateMods = [
        preferredMod,
        ...nextLayout.modules.filter(
          (m) =>
            m.id !== preferredMod.id &&
            m.shape !== 'docking_port' &&
            m.shape !== 'life_support'
        ),
      ];
      let placed = false;
      for (const mod of candidateMods) {
        if (placed) break;
        const xSteps =
          mod.shape === 'node'
            ? [-0.9, 0.9]
            : [-mod.length * 0.28, 0, mod.length * 0.28];
        const zOff = mod.shape === 'node' ? 0.95 : mod.radius * 0.54;
        const zSteps = mod.shape === 'node' ? [zOff, -zOff] : [-zOff, zOff];
        for (const lx of xSteps) {
          if (placed) break;
          for (const lz of zSteps) {
            const worldPos = moduleLocalToWorld([lx, 0, lz], mod).map((n) =>
              Number(n.toFixed(2))
            ) as Vec3;
            const probe: HabitatZone = {
              id: '__custom_probe__',
              name: cleanName,
              type: baseType,
              moduleId: mod.id,
              position: worldPos,
              rotation: [0, mod.rotation[1] || 0, 0],
              dimensions: dims,
              volume: Number((dims[0] * dims[1] * dims[2]).toFixed(2)),
              noiseClass: opts.noiseClass || meta.noiseClass,
            };
            const cyl = checkZoneWithinModuleCylinder(
              probe,
              mod,
              HABITAT_RULES.hullWallThicknessM
            );
            if (!cyl.inside) continue;
            const blk = checkCorridorAndHatchBlockage(
              probe,
              mod,
              nextLayout.hatches,
              HABITAT_RULES.minCorridorWidthM
            );
            if (blk.blocksCorridor || blk.blockedHatchIds.length > 0) continue;
            const overlapsAny = nextLayout.zones.some(
              (existing) => zonesOverlap(probe, existing).overlapping
            );
            if (!overlapsAny) {
              chosenMod = mod;
              chosenPos = worldPos;
              placed = true;
              break;
            }
          }
        }
      }
    }

    const newZone: HabitatZone = {
      id: uid('zone-custom'),
      name: cleanName,
      customLabel: cleanName,
      customColor: opts.color || meta.color,
      isCustom: true,
      type: baseType,
      moduleId: chosenMod.id,
      position: chosenPos,
      rotation: [0, chosenMod.rotation[1] || 0, 0],
      dimensions: dims,
      volume: Number((dims[0] * dims[1] * dims[2]).toFixed(2)),
      noiseClass: opts.noiseClass || meta.noiseClass,
    };

    nextLayout.zones.push(newZone);
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);

    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      selectedId: newZone.id,
      selectedKind: 'zone',
      selectedZoneIds: [newZone.id],
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      toastMessage: `Added custom zone "${cleanName}".`,
    });
  },

  deleteZone: (zoneId) => {
    get().deleteZones([zoneId]);
  },

  deleteZones: (zoneIds) => {
    const s = get();
    const targetIds =
      zoneIds && zoneIds.length > 0
        ? zoneIds
        : s.selectedZoneIds.length > 0
        ? s.selectedZoneIds
        : s.selectedKind === 'zone' && s.selectedId
        ? [s.selectedId]
        : [];
    if (targetIds.length === 0) return;

    const unlocked = s.layout.zones.filter((z) => targetIds.includes(z.id) && !z.locked);
    if (unlocked.length === 0) {
      set({ toastMessage: 'Cannot delete locked zone. Unlock first.' });
      return;
    }

    const delSet = new Set(unlocked.map((z) => z.id));
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    nextLayout.zones = nextLayout.zones.filter((z) => !delSet.has(z.id));
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    const remainingSelected = s.selectedZoneIds.filter((id) => !delSet.has(id));

    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      selectedZoneIds: remainingSelected,
      selectedId: remainingSelected[0] || (s.selectedId && !delSet.has(s.selectedId) ? s.selectedId : null),
      selectedKind:
        remainingSelected.length > 0
          ? 'zone'
          : s.selectedId && !delSet.has(s.selectedId)
          ? s.selectedKind
          : null,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  duplicateZones: (zoneIds) => {
    const s = get();
    const targetIds =
      zoneIds && zoneIds.length > 0
        ? zoneIds
        : s.selectedZoneIds.length > 0
        ? s.selectedZoneIds
        : s.selectedKind === 'zone' && s.selectedId
        ? [s.selectedId]
        : [];
    if (targetIds.length === 0) return;

    const sources = s.layout.zones.filter((z) => targetIds.includes(z.id));
    if (sources.length === 0) return;

    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const newIds: string[] = [];

    for (const src of sources) {
      const nextPos: Vec3 = [
        Number((src.position[0] + 0.5).toFixed(2)),
        src.position[1],
        Number((src.position[2] + (src.position[2] >= 0 ? -0.4 : 0.4)).toFixed(2)),
      ];
      const clone: HabitatZone = {
        ...JSON.parse(JSON.stringify(src)),
        id: uid(`zone-${src.type}`),
        locked: false,
        position: nextPos,
        moduleId: findNearestModuleForPoint(nextLayout.modules, nextPos, src.moduleId),
      };
      nextLayout.zones.push(clone);
      newIds.push(clone.id);
    }

    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      selectedZoneIds: newIds,
      selectedId: newIds[0] || null,
      selectedKind: newIds.length > 0 ? 'zone' : null,
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      toastMessage: `Duplicated ${newIds.length} zone${newIds.length > 1 ? 's' : ''}.`,
    });
  },

  copySelectedZones: () => {
    const s = get();
    const targetIds =
      s.selectedZoneIds.length > 0
        ? s.selectedZoneIds
        : s.selectedKind === 'zone' && s.selectedId
        ? [s.selectedId]
        : [];
    const copied = s.layout.zones
      .filter((z) => targetIds.includes(z.id))
      .map((z) => JSON.parse(JSON.stringify(z)) as HabitatZone);
    if (copied.length === 0) return;
    set({
      clipboardZones: copied,
      toastMessage: `Copied ${copied.length} zone${copied.length > 1 ? 's' : ''}.`,
    });
  },

  pasteClipboardZones: (centerXZ) => {
    const s = get();
    if (s.clipboardZones.length === 0) return;
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);

    const avgX =
      s.clipboardZones.reduce((acc, z) => acc + z.position[0], 0) / s.clipboardZones.length;
    const avgZ =
      s.clipboardZones.reduce((acc, z) => acc + z.position[2], 0) / s.clipboardZones.length;

    const dx = centerXZ ? centerXZ[0] - avgX : 0.6;
    const dz = centerXZ ? centerXZ[1] - avgZ : 0.35;

    const pastedIds: string[] = [];
    for (const src of s.clipboardZones) {
      const pos: Vec3 = [
        Number((src.position[0] + dx).toFixed(2)),
        src.position[1],
        Number((src.position[2] + dz).toFixed(2)),
      ];
      const pasted: HabitatZone = {
        ...JSON.parse(JSON.stringify(src)),
        id: uid(`zone-${src.type}`),
        locked: false,
        position: pos,
        moduleId: findNearestModuleForPoint(nextLayout.modules, pos, src.moduleId),
      };
      nextLayout.zones.push(pasted);
      pastedIds.push(pasted.id);
    }

    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      selectedZoneIds: pastedIds,
      selectedId: pastedIds[0] || null,
      selectedKind: pastedIds.length > 0 ? 'zone' : null,
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  toggleZonesLock: (zoneIds, forceLock) => {
    const s = get();
    const targetIds =
      zoneIds && zoneIds.length > 0
        ? zoneIds
        : s.selectedZoneIds.length > 0
        ? s.selectedZoneIds
        : s.selectedKind === 'zone' && s.selectedId
        ? [s.selectedId]
        : [];
    if (targetIds.length === 0) return;

    const targetZones = s.layout.zones.filter((z) => targetIds.includes(z.id));
    if (targetZones.length === 0) return;

    const nextLocked =
      forceLock !== undefined ? forceLock : !targetZones.every((z) => Boolean(z.locked));

    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const setIds = new Set(targetIds);
    nextLayout.zones = nextLayout.zones.map((z) =>
      setIds.has(z.id) ? { ...z, locked: nextLocked } : z
    );
    nextLayout.updatedAt = new Date().toISOString();

    set({
      layout: nextLayout,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      toastMessage: nextLocked
        ? `Locked ${targetZones.length} zone${targetZones.length > 1 ? 's' : ''}.`
        : `Unlocked ${targetZones.length} zone${targetZones.length > 1 ? 's' : ''}.`,
    });
  },

  swapZones: (zoneAId, zoneBId) => {
    const s = get();
    const za = s.layout.zones.find((z) => z.id === zoneAId);
    const zb = s.layout.zones.find((z) => z.id === zoneBId);
    if (!za || !zb || za.id === zb.id) return;
    if (za.locked || zb.locked) {
      set({ toastMessage: 'Cannot swap a locked zone.' });
      return;
    }

    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const ia = nextLayout.zones.findIndex((z) => z.id === zoneAId);
    const ib = nextLayout.zones.findIndex((z) => z.id === zoneBId);

    const aPos: Vec3 = [...nextLayout.zones[ia].position];
    const aMod = nextLayout.zones[ia].moduleId;
    const aRot: Vec3 = [...nextLayout.zones[ia].rotation];

    nextLayout.zones[ia] = {
      ...nextLayout.zones[ia],
      position: [...nextLayout.zones[ib].position],
      moduleId: nextLayout.zones[ib].moduleId,
      rotation: [...nextLayout.zones[ib].rotation],
    };
    nextLayout.zones[ib] = {
      ...nextLayout.zones[ib],
      position: aPos,
      moduleId: aMod,
      rotation: aRot,
    };

    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      selectedZoneIds: [zoneAId],
      selectedId: zoneAId,
      selectedKind: 'zone',
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      toastMessage: `Swapped ${za.name} ↔ ${zb.name}.`,
    });
  },

  applyStarterTemplate: (templateId) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const templateLayout = buildStarterTemplateLayout(templateId);
    const validation = validateHabitatLayout(templateLayout);
    set({
      mission: templateLayout.mission,
      layout: templateLayout,
      validation,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      selectedId: null,
      selectedKind: null,
      selectedZoneIds: [],
      optimizerOpen: false,
      optimizationCandidates: [],
      previewCandidateId: null,
      activeSimTool: null,
      noiseHeatmap: false,
      emergencyMode: false,
      crewDayPlaying: false,
      spofHighlightHatchIds: [],
      breakTestFocusHatchId: null,
      breakTestShowSweep: false,
      breakTestPreviewFix: null,
      bodyClearanceConfig: { ...s.bodyClearanceConfig, active: false },
      flyInTrigger: s.flyInTrigger + 1,
      toastMessage: `Loaded template: ${templateLayout.name} (${validation.totalScore}/100).`,
    });
  },

  applyImportedBlueprintLayout: (nextLayout, message) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const clean = sanitizeLayoutZones(nextLayout);
    const validation = validateHabitatLayout(clean);
    set({
      mission: clean.mission,
      layout: clean,
      validation,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      selectedId: null,
      selectedKind: null,
      selectedZoneIds: [],
      optimizerOpen: false,
      optimizationCandidates: [],
      previewCandidateId: null,
      activeSimTool: null,
      noiseHeatmap: false,
      emergencyMode: false,
      crewDayPlaying: false,
      spofHighlightHatchIds: [],
      breakTestFocusHatchId: null,
      breakTestShowSweep: false,
      breakTestPreviewFix: null,
      bodyClearanceConfig: { ...s.bodyClearanceConfig, active: false },
      cutawayView: true,
      activeScreen: 'editor',
      blueprintModalOpen: false,
      flyInTrigger: s.flyInTrigger + 1,
      toastMessage:
        message ||
        `Converted blueprint to 2D & 3D habitat "${clean.name}" (${validation.totalScore}/100).`,
    });
  },

  addModule: (shape) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const anchor =
      nextLayout.modules.find((m) => m.shape === 'node') || nextLayout.modules[0];

    const newId = `mod-${shape}-${Date.now().toString(36).slice(-4)}`;
    const len = shape === 'cylinder' ? 6.5 : shape === 'node' ? 3.8 : 2.3;
    const rad = shape === 'cylinder' ? 2.15 : shape === 'node' ? 2.0 : 1.4;

    // Place on -Z or +Z branch if clear, else extend along +X
    const existingMaxX = Math.max(
      ...nextLayout.modules.map((m) => m.position[0] + m.length / 2)
    );
    const pos: Vec3 = [Number((existingMaxX + len / 2).toFixed(2)), 0, 0];

    const nearest = nextLayout.modules.reduce((best, m) => {
      const d = Math.hypot(m.position[0] - pos[0], m.position[2] - pos[2]);
      return d < best.d ? { m, d } : best;
    }, { m: anchor, d: Infinity }).m;

    const newMod: HabitatModule = {
      id: newId,
      name:
        shape === 'cylinder'
          ? 'Auxiliary Habitation Cylinder'
          : shape === 'node'
          ? 'Auxiliary Hub Node'
          : shape === 'docking_port'
          ? 'Auxiliary Docking Port'
          : 'Auxiliary Life-Support Unit',
      shape,
      position: pos,
      rotation: [0, 0, 0],
      length: len,
      radius: rad,
      connections: nearest ? [nearest.id] : [],
    };
    if (nearest) {
      nearest.connections.push(newId);
      const hatchPos: Vec3 = [
        Number((pos[0] - len / 2).toFixed(2)),
        0,
        0,
      ];
      nextLayout.hatches.push({
        id: `hatch-${Date.now().toString(36).slice(-4)}`,
        label: `${newMod.name} Hatch`,
        moduleAId: nearest.id,
        moduleBId: newId,
        position: hatchPos,
        isExit: false,
      });
    }
    if (shape === 'docking_port') {
      nextLayout.hatches.push({
        id: `hatch-exit-${Date.now().toString(36).slice(-4)}`,
        label: 'Auxiliary EVA Exit',
        moduleAId: newId,
        moduleBId: null,
        position: [Number((pos[0] + len / 2).toFixed(2)), 0, 0],
        isExit: true,
      });
    }

    nextLayout.modules.push(newMod);
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      selectedId: newMod.id,
      selectedKind: 'module',
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  addModuleAt: (opts) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const shape = opts.shape || 'cylinder';
    const len = Math.max(2.0, Math.min(16.0, Number(opts.length.toFixed(2))));
    const rad = Math.max(1.2, Math.min(4.5, Number(opts.radius.toFixed(2))));
    const newId = uid(`mod-${shape}`);
    const pos: Vec3 = [
      Number(opts.position[0].toFixed(2)),
      Number(opts.position[1].toFixed(2)),
      Number(opts.position[2].toFixed(2)),
    ];

    // Find nearby modules whose boundary is within 1.5m to auto-connect cleanly
    const adjacent = nextLayout.modules.filter((m) => {
      const dx = Math.abs(m.position[0] - pos[0]);
      const dz = Math.abs(m.position[2] - pos[2]);
      const reachX = (m.length + len) / 2 + 1.5;
      const reachZ = m.radius + rad + 1.5;
      return dx <= reachX && dz <= reachZ;
    });

    const newMod: HabitatModule = {
      id: newId,
      name:
        opts.name?.trim() ||
        `Module ${nextLayout.modules.length + 1}`,
      shape,
      position: pos,
      rotation: [0, opts.rotationY || 0, 0],
      length: len,
      radius: rad,
      connections: adjacent.map((m) => m.id),
    };

    for (const m of adjacent) {
      if (!m.connections.includes(newId)) {
        m.connections.push(newId);
      }
      nextLayout.hatches.push({
        id: uid('hatch'),
        label: `${m.name} ↔ ${newMod.name}`,
        moduleAId: m.id,
        moduleBId: newId,
        position: [
          Number(((m.position[0] + pos[0]) * 0.5).toFixed(2)),
          0,
          Number(((m.position[2] + pos[2]) * 0.5).toFixed(2)),
        ],
        isExit: false,
      });
    }

    if (shape === 'docking_port' || adjacent.length === 0) {
      nextLayout.hatches.push({
        id: uid('hatch-exit'),
        label: `${newMod.name} EVA Exit`,
        moduleAId: newId,
        moduleBId: null,
        position: [Number((pos[0] + len / 2).toFixed(2)), 0, pos[2]],
        isExit: true,
      });
    }

    nextLayout.modules.push(newMod);
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      selectedId: newMod.id,
      selectedKind: 'module',
      selectedZoneIds: [],
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      toastMessage: `Added "${newMod.name}" (${len.toFixed(1)}×${(rad * 2).toFixed(1)} m).`,
    });
  },

  deleteModule: (moduleId) => {
    const s = get();
    if (s.layout.modules.length <= 1) {
      set({ toastMessage: 'Cannot delete the last module in the station.' });
      return;
    }
    const target = s.layout.modules.find((m) => m.id === moduleId);
    if (!target) return;

    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    nextLayout.modules = nextLayout.modules
      .filter((m) => m.id !== moduleId)
      .map((m) => ({
        ...m,
        connections: m.connections.filter((cid) => cid !== moduleId),
      }));
    nextLayout.zones = nextLayout.zones.filter((z) => z.moduleId !== moduleId);
    nextLayout.hatches = nextLayout.hatches.filter(
      (h) => h.moduleAId !== moduleId && h.moduleBId !== moduleId
    );
    nextLayout.updatedAt = new Date().toISOString();
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      selectedId: s.selectedId === moduleId ? null : s.selectedId,
      selectedKind: s.selectedId === moduleId ? null : s.selectedKind,
      selectedZoneIds: s.selectedZoneIds.filter((zid) =>
        nextLayout.zones.some((z) => z.id === zid)
      ),
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      toastMessage: `Deleted module "${target.name}".`,
    });
  },

  connectModules: (modAId, modBId) => {
    if (!modAId || !modBId || modAId === modBId) return;
    const s = get();
    const modA = s.layout.modules.find((m) => m.id === modAId);
    const modB = s.layout.modules.find((m) => m.id === modBId);
    if (!modA || !modB) return;

    const alreadyHatch = s.layout.hatches.some(
      (h) =>
        (h.moduleAId === modAId && h.moduleBId === modBId) ||
        (h.moduleAId === modBId && h.moduleBId === modAId)
    );
    if (alreadyHatch) {
      set({ toastMessage: `${modA.name} and ${modB.name} are already connected.` });
      return;
    }

    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const nextA = nextLayout.modules.find((m) => m.id === modAId)!;
    const nextB = nextLayout.modules.find((m) => m.id === modBId)!;

    if (!nextA.connections.includes(modBId)) nextA.connections.push(modBId);
    if (!nextB.connections.includes(modAId)) nextB.connections.push(modAId);

    const newHatch: HabitatHatch = {
      id: uid('hatch-conn'),
      label: `${nextA.name} ↔ ${nextB.name}`,
      moduleAId: modAId,
      moduleBId: modBId,
      position: [
        Number(((nextA.position[0] + nextB.position[0]) * 0.5).toFixed(2)),
        Number(((nextA.position[1] + nextB.position[1]) * 0.5).toFixed(2)),
        Number(((nextA.position[2] + nextB.position[2]) * 0.5).toFixed(2)),
      ],
      isExit: false,
    };
    nextLayout.hatches.push(newHatch);
    nextLayout.updatedAt = new Date().toISOString();

    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      selectedId: newHatch.id,
      selectedKind: 'hatch',
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      toastMessage: `Connected ${nextA.name} ↔ ${nextB.name}.`,
    });
  },

  updateHatch: (hatchId, patch, recordHistory = true) => {
    const s = get();
    const prevSnapshot = recordHistory ? cloneLayout(s.layout) : null;
    const nextLayout = cloneLayout(s.layout);
    const idx = nextLayout.hatches.findIndex((h) => h.id === hatchId);
    if (idx === -1) return;

    const current = nextLayout.hatches[idx];
    const nextPos: Vec3 = patch.position
      ? [
          Number((Number.isFinite(patch.position[0]) ? patch.position[0] : 0).toFixed(2)),
          Number((Number.isFinite(patch.position[1]) ? patch.position[1] : 0).toFixed(2)),
          Number((Number.isFinite(patch.position[2]) ? patch.position[2] : 0).toFixed(2)),
        ]
      : current.position;

    nextLayout.hatches[idx] = {
      ...current,
      ...patch,
      position: nextPos,
    };
    nextLayout.updatedAt = new Date().toISOString();

    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      history: prevSnapshot ? [...s.history.slice(-24), prevSnapshot] : s.history,
      future: prevSnapshot ? [] : s.future,
    });
  },

  toggleHatchBlocked: (hatchId) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const h = nextLayout.hatches.find((item) => item.id === hatchId);
    if (!h) return;
    h.blocked = !h.blocked;
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      breakTestFocusHatchId: h.blocked ? hatchId : null,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  toggleHatchExit: (hatchId) => {
    const s = get();
    const prevSnapshot = cloneLayout(s.layout);
    const nextLayout = cloneLayout(s.layout);
    const h = nextLayout.hatches.find((item) => item.id === hatchId);
    if (!h) return;
    h.isExit = !h.isExit;
    const validation = validateHabitatLayout(nextLayout);
    set({
      layout: nextLayout,
      validation,
      breakTestPreviewFix: null,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
    });
  },

  undo: () => {
    const s = get();
    if (s.history.length === 0) return;
    const prev = s.history[s.history.length - 1];
    const nextHistory = s.history.slice(0, -1);
    const validation = validateHabitatLayout(prev);
    const validSelected = s.selectedZoneIds.filter((id) =>
      prev.zones.some((z) => z.id === id)
    );
    set({
      layout: prev,
      mission: prev.mission,
      validation,
      breakTestPreviewFix: null,
      selectedZoneIds: validSelected,
      selectedId:
        validSelected[0] ||
        (prev.zones.some((z) => z.id === s.selectedId) ||
        prev.modules.some((m) => m.id === s.selectedId) ||
        prev.hatches.some((h) => h.id === s.selectedId)
          ? s.selectedId
          : null),
      history: nextHistory,
      future: [cloneLayout(s.layout), ...s.future.slice(0, 24)],
    });
  },

  redo: () => {
    const s = get();
    if (s.future.length === 0) return;
    const next = s.future[0];
    const nextFuture = s.future.slice(1);
    const validation = validateHabitatLayout(next);
    const validSelected = s.selectedZoneIds.filter((id) =>
      next.zones.some((z) => z.id === id)
    );
    set({
      layout: next,
      mission: next.mission,
      validation,
      breakTestPreviewFix: null,
      selectedZoneIds: validSelected,
      selectedId:
        validSelected[0] ||
        (next.zones.some((z) => z.id === s.selectedId) ||
        next.modules.some((m) => m.id === s.selectedId) ||
        next.hatches.some((h) => h.id === s.selectedId)
          ? s.selectedId
          : null),
      history: [...s.history.slice(-24), cloneLayout(s.layout)],
      future: nextFuture,
    });
  },

  runOptimizer: () => {
    const s = get();
    const candidates = optimizeHabitatLayout(s.layout);
    set({
      optimizerOpen: true,
      optimizationCandidates: candidates,
      previewCandidateId: candidates[0]?.id || null,
      activeSimTool: null,
      noiseHeatmap: false,
      emergencyMode: false,
      crewDayPlaying: false,
      spofHighlightHatchIds: [],
      bodyClearanceConfig: { ...s.bodyClearanceConfig, active: false },
      emergencyDrill: s.emergencyDrill.active
        ? { ...s.emergencyDrill, active: false }
        : s.emergencyDrill,
      firstPersonMode: s.emergencyDrill.active ? false : s.firstPersonMode,
      cutawayView: !s.firstPersonMode ? true : s.cutawayView,
    });
  },

  closeOptimizer: () =>
    set({
      optimizerOpen: false,
      previewCandidateId: null,
    }),

  setPreviewCandidate: (id) => set({ previewCandidateId: id }),

  acceptOptimization: (candidateId) => {
    const s = get();
    const cand = s.optimizationCandidates.find((c) => c.id === candidateId);
    if (!cand) return;
    const prevScore = s.validation.totalScore;
    const prevSnapshot = cloneLayout(s.layout);
    const accepted = cloneLayout(cand.proposedLayout);
    accepted.version = (s.layout.version || 1) + 1;

    set({
      layout: accepted,
      validation: cand.validation,
      breakTestPreviewFix: null,
      history: [...s.history.slice(-24), prevSnapshot],
      future: [],
      optimizerOpen: false,
      optimizationCandidates: [],
      previewCandidateId: null,
      scoreAnimation: {
        from: prevScore,
        to: cand.validation.totalScore,
        nonce: Date.now(),
      },
      toastMessage: `Applied optimization: ${cand.title}`,
    });
  },

  saveAutosaveDraft: () => {
    const s = get();
    const savedAt = writeAutosaveDraft(s.layout);
    if (savedAt) {
      set({ lastAutosavedAt: savedAt });
    }
  },

  loadSavedLayouts: async () => {
    const localRecords = readBrowserSavedLayouts();
    try {
      const resp = await fetch('/api/layouts');
      if (resp.ok) {
        const data = await resp.json();
        const serverRecords: SavedLayoutRecord[] = data.layouts || [];
        // Merge any browser-only records not yet on server
        const mergedMap = new Map<string, SavedLayoutRecord>();
        for (const r of serverRecords) mergedMap.set(r.id, r);
        for (const r of localRecords) {
          if (!mergedMap.has(r.id)) mergedMap.set(r.id, r);
        }
        const merged = Array.from(mergedMap.values());
        set((s) => ({
          savedLayouts: merged,
          storageStatus: data.source || 'server_local',
          compareIds:
            s.compareIds.length >= 2
              ? s.compareIds.filter((id) => merged.some((m) => m.id === id))
              : merged.slice(0, 2).map((m) => m.id),
        }));
        return;
      }
    } catch {
      // Fallback to browser localStorage
    }
    if (localRecords.length > 0) {
      set({ savedLayouts: localRecords, storageStatus: 'browser_local' });
    }
  },

  saveCurrentLayout: async (customName) => {
    const s = get();
    const now = new Date().toISOString();
    const versionNum = (s.layout.version || 1) + 1;
    const saveId = `layout-${Date.now().toString(36)}`;
    const snapshot: HabitatLayout = {
      ...cloneLayout(s.layout),
      id: saveId,
      name: customName?.trim() || `${s.layout.name} (v${versionNum})`,
      version: versionNum,
      parentVersionId: s.layout.id,
      updatedAt: now,
    };
    const validation = validateHabitatLayout(snapshot);

    let record: SavedLayoutRecord = {
      id: saveId,
      name: snapshot.name,
      layout: snapshot,
      validation,
      savedAt: now,
      storageSource: 'browser_local',
    };

    try {
      const resp = await fetch('/api/layouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: snapshot.name, layout: snapshot }),
      });
      if (resp.ok) {
        const data = await resp.json();
        record = data.record;
      }
    } catch {
      // Local fallback below
    }

    const updatedList = [record, ...s.savedLayouts.filter((r) => r.id !== record.id)];
    writeBrowserSavedLayouts(updatedList);
    set({
      layout: { ...s.layout, version: versionNum },
      savedLayouts: updatedList,
      storageStatus: record.storageSource,
      compareIds:
        s.compareIds.length < 2
          ? [record.id, ...s.compareIds].slice(0, 2)
          : [s.compareIds[0], record.id],
      toastMessage: `Saved "${record.name}" (${record.validation.totalScore}/100).`,
    });
    return record;
  },

  loadSavedIntoEditor: (record) => {
    const s = get();
    const clean = sanitizeLayoutZones(record.layout);
    const validation = validateHabitatLayout(clean);
    set({
      mission: clean.mission,
      layout: clean,
      validation,
      history: [],
      future: [],
      selectedId: null,
      selectedKind: null,
      selectedZoneIds: [],
      optimizerOpen: false,
      optimizationCandidates: [],
      previewCandidateId: null,
      activeSimTool: null,
      noiseHeatmap: false,
      emergencyMode: false,
      crewDayPlaying: false,
      spofHighlightHatchIds: [],
      breakTestFocusHatchId: null,
      breakTestShowSweep: false,
      breakTestPreviewFix: null,
      bodyClearanceConfig: { ...s.bodyClearanceConfig, active: false },
      emergencyDrill: s.emergencyDrill.active
        ? { ...s.emergencyDrill, active: false }
        : s.emergencyDrill,
      firstPersonMode: false,
      activeScreen: 'editor',
      flyInTrigger: s.flyInTrigger + 1,
      toastMessage: `Loaded "${record.name}" into Editor.`,
    });
  },

  deleteSavedLayout: async (id) => {
    const s = get();
    try {
      await fetch(`/api/layouts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // Ignore network failure for local delete
    }
    const next = s.savedLayouts.filter((r) => r.id !== id);
    writeBrowserSavedLayouts(next);
    set({
      savedLayouts: next,
      compareIds: s.compareIds.filter((cid) => cid !== id),
    });
  },

  toggleCompareId: (id) =>
    set((s) => {
      if (s.compareIds.includes(id)) {
        return { compareIds: s.compareIds.filter((c) => c !== id) };
      }
      if (s.compareIds.length >= 3) {
        return { compareIds: [...s.compareIds.slice(1), id] };
      }
      return { compareIds: [...s.compareIds, id] };
    }),

  importLayoutJson: (jsonText) => {
    try {
      const parsed = JSON.parse(jsonText);
      const layoutCandidate = (parsed.layout ?? parsed) as HabitatLayout;
      if (
        !layoutCandidate ||
        typeof layoutCandidate.name !== 'string' ||
        !Array.isArray(layoutCandidate.modules) ||
        !Array.isArray(layoutCandidate.zones) ||
        !Array.isArray(layoutCandidate.hatches) ||
        !layoutCandidate.mission
      ) {
        return { ok: false, error: 'JSON does not match the HabiForge HabitatLayout schema.' };
      }
      const clean = sanitizeLayoutZones(layoutCandidate);
      const validation = validateHabitatLayout(clean);
      set({
        mission: clean.mission,
        layout: clean,
        validation,
        breakTestFocusHatchId: null,
        breakTestShowSweep: false,
        breakTestPreviewFix: null,
        history: [],
        future: [],
        selectedId: null,
        selectedKind: null,
        selectedZoneIds: [],
        activeScreen: 'editor',
        toastMessage: `Imported "${clean.name}" (${validation.totalScore}/100).`,
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON file.' };
    }
  },

  clearToast: () => set({ toastMessage: null }),
}));
