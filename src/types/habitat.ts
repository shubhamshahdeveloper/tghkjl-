export type ZoneType =
  | 'sleep'
  | 'hygiene'
  | 'food'
  | 'exercise'
  | 'work'
  | 'medical'
  | 'storage';

export type ModuleShape = 'cylinder' | 'node' | 'docking_port' | 'life_support';

export type HabitatTopology = 'single_cylinder' | 'modular_station';

export type NoiseClass = 'quiet' | 'moderate' | 'loud';

export type IssueSeverity = 'critical' | 'warning' | 'pass';

export type RuleCategory =
  | 'Safety'
  | 'Space Efficiency'
  | 'Crew Comfort'
  | 'Accessibility'
  | 'Functional Arrangement';

export type LayoutStrategy = 'space_efficient' | 'crew_comfort' | 'safety_focused';

export type Vec3 = [number, number, number];

export interface HabitatModule {
  id: string;
  name: string;
  shape: ModuleShape;
  position: Vec3;
  rotation: Vec3;
  length: number;
  radius: number;
  connections: string[];
}

export interface HabitatZone {
  id: string;
  name: string;
  type: ZoneType;
  moduleId: string;
  position: Vec3;
  rotation: Vec3;
  dimensions: Vec3; // [lengthX, heightY, widthZ] in meters
  volume: number;
  noiseClass: NoiseClass;
  sharedWith?: ZoneType[];
  locked?: boolean;
  customLabel?: string;
  customColor?: string;
  isCustom?: boolean;
}

export interface HabitatHatch {
  id: string;
  label: string;
  moduleAId: string;
  moduleBId: string | null; // null if external EVA / docking exit hatch
  position: Vec3;
  isExit: boolean;
  blocked?: boolean;
}

export interface MissionConfig {
  id: string;
  name: string;
  crewSize: number;
  missionDays: number;
  habitatShape: HabitatTopology;
  moduleLength: number;
  moduleRadius: number;
  moduleCount: number;
  requiredZones: ZoneType[];
  notes: string;
  targetVolumePerCrew?: number;
}

export interface HabitatLayout {
  id: string;
  name: string;
  strategy?: LayoutStrategy | 'custom';
  mission: MissionConfig;
  modules: HabitatModule[];
  zones: HabitatZone[];
  hatches: HabitatHatch[];
  createdAt: string;
  updatedAt: string;
  version: number;
  parentVersionId?: string;
}

export interface ValidationIssue {
  id: string;
  severity: IssueSeverity;
  category: RuleCategory;
  ruleName: string;
  affectedIds: string[];
  measuredValue: string;
  limit: string;
  reason: string;
  source: string;
  suggestedFix: string;
  exitPathIds?: string[];
}

export interface CategoryScores {
  safety: number; // max 35
  spaceEfficiency: number; // max 25
  crewComfort: number; // max 20
  accessibility: number; // max 10
  functionalArrangement: number; // max 10
}

export interface VolumeStats {
  totalHullVolume: number;
  netHabitableVolume: number;
  usedZoneVolume: number;
  volumePerCrew: number;
  targetVolumePerCrew: number;
  corridorVolume: number;
  utilizationRatio: number;
  sharedVolumeSavings: number;
}

export interface ExitPathResult {
  zoneId: string;
  reachable: boolean;
  pathPoints: Vec3[];
  exitHatchId: string | null;
  hops: number;
  distanceMeters: number;
}

export interface ValidationResult {
  totalScore: number;
  uncappedScore: number;
  cappedByCriticalSafety: boolean;
  categoryScores: CategoryScores;
  issues: ValidationIssue[];
  criticalCount: number;
  warningCount: number;
  passedCount: number;
  volumeStats: VolumeStats;
  exitPaths: ExitPathResult[];
  rulesDisclaimer: string;
}

export interface OptimizationCandidate {
  id: string;
  rank: number;
  title: string;
  reason: string;
  scoreGain: number;
  newScore: number;
  previousScore: number;
  changedZoneIds: string[];
  proposedLayout: HabitatLayout;
  validation: ValidationResult;
}

export interface SavedLayoutRecord {
  id: string;
  name: string;
  layout: HabitatLayout;
  validation: ValidationResult;
  savedAt: string;
  storageSource: 'mongodb' | 'server_local' | 'browser_local';
}
