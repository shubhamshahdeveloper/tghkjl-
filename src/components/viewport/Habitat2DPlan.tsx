import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layer, Line, Rect, Circle, Text, Group, Stage } from 'react-konva';
import type Konva from 'konva';
import {
  Box,
  Copy,
  Link2,
  Lock,
  Maximize2,
  PencilRuler,
  RotateCw,
  Ruler,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  type AlignmentGuide2D,
  compute2DConflicts,
  snapZonePosition2D,
  validateZoneCandidate2D,
  type Zone2DValidationResult,
} from '../../engine/plan2dHelpers';
import { EXIT_HATCH_COLOR, HABITAT_RULES, ZONE_META } from '../../engine/rulesEngine';
import {
  evaluateBreakTest,
  runBodyClearanceCheck,
  sampleCrewAvatarsAtHour,
} from '../../engine/simulations';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';
import type { HabitatModule, HabitatZone, Vec3 } from '../../types/habitat';
import { getZoneSeverityMap } from './habitatThreeBuilder';

interface Camera2D {
  cx: number;
  cz: number;
  pxPerMeter: number;
}

interface ContextMenuState {
  zoneId: string;
  x: number;
  y: number;
}

interface SwapPromptState {
  movedId: string;
  movedName: string;
  targetId: string;
  targetName: string;
  prevPos: Vec3;
  prevModuleId: string;
}

interface MeasureSegment {
  id: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

type DragInteraction =
  | {
      mode: 'move_zone';
      primaryId: string;
      offsetX: number;
      offsetZ: number;
      startClientX: number;
      startClientY: number;
      hasMoved: boolean;
      initialZones: Record<string, { position: Vec3; moduleId: string }>;
    }
  | {
      mode: 'resize_zone';
      zoneId: string;
      sxSign: -1 | 1;
      szSign: -1 | 1;
      oppWorldX: number;
      oppWorldZ: number;
      yaw: number;
      height: number;
      hasResized: boolean;
      startPos: Vec3;
      startDims: Vec3;
    }
  | {
      mode: 'move_module';
      moduleId: string;
      offsetX: number;
      offsetZ: number;
      startClientX: number;
      startClientY: number;
      hasMoved: boolean;
    }
  | {
      mode: 'resize_module';
      moduleId: string;
      hasResized: boolean;
      yaw: number;
    }
  | {
      mode: 'draw_module';
      startWx: number;
      startWz: number;
      curWx: number;
      curWz: number;
    }
  | {
      mode: 'draw_zone';
      startWx: number;
      startWz: number;
      curWx: number;
      curWz: number;
    }
  | {
      mode: 'measure';
      ax: number;
      az: number;
      bx: number;
      bz: number;
    }
  | {
      mode: 'pan';
      startClientX: number;
      startClientY: number;
      startCx: number;
      startCz: number;
    }
  | {
      mode: 'marquee';
      startWx: number;
      startWz: number;
      curWx: number;
      curWz: number;
      additive: boolean;
    };

export interface Habitat2DPlanProps {
  compact?: boolean;
}

export const Habitat2DPlan: React.FC<Habitat2DPlanProps> = ({ compact = false }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewSize, setViewSize] = useState({ width: compact ? 320 : 960, height: compact ? 200 : 560 });
  const [cam, setCam] = useState<Camera2D>({ cx: 0, cz: 0, pxPerMeter: compact ? 16 : 38 });
  const [spaceDown, setSpaceDown] = useState(false);
  const [cursorWorld, setCursorWorld] = useState<{ x: number; z: number } | null>(null);
  const [measurements, setMeasurements] = useState<MeasureSegment[]>([]);
  const [connectSourceModId, setConnectSourceModId] = useState<string | null>(null);

  const layout = useHabiForgeStore((s) => s.layout);
  const validation = useHabiForgeStore((s) => s.validation);
  const selectedId = useHabiForgeStore((s) => s.selectedId);
  const selectedKind = useHabiForgeStore((s) => s.selectedKind);
  const selectedZoneIds = useHabiForgeStore((s) => s.selectedZoneIds);
  const hoveredId = useHabiForgeStore((s) => s.hoveredId);
  const hiddenZoneTypes = useHabiForgeStore((s) => s.hiddenZoneTypes);
  const snapEnabled = useHabiForgeStore((s) => s.snapEnabled);
  const showGrid = useHabiForgeStore((s) => s.showGrid);
  const showLabels = useHabiForgeStore((s) => s.showLabels);
  const showMeasurements = useHabiForgeStore((s) => s.showMeasurements);
  const noiseHeatmap = useHabiForgeStore((s) => s.noiseHeatmap);
  const emergencyMode = useHabiForgeStore((s) => s.emergencyMode);
  const dragPaletteZoneType = useHabiForgeStore((s) => s.dragPaletteZoneType);
  const flyInTrigger = useHabiForgeStore((s) => s.flyInTrigger);
  const optimizationCandidates = useHabiForgeStore((s) => s.optimizationCandidates);
  const previewCandidateId = useHabiForgeStore((s) => s.previewCandidateId);
  const activeSimTool = useHabiForgeStore((s) => s.activeSimTool);
  const crewDayHour = useHabiForgeStore((s) => s.crewDayHour);
  const spofHighlightHatchIds = useHabiForgeStore((s) => s.spofHighlightHatchIds);
  const breakTestFocusHatchId = useHabiForgeStore((s) => s.breakTestFocusHatchId);
  const breakTestPreviewFix = useHabiForgeStore((s) => s.breakTestPreviewFix);
  const emergencyDrill = useHabiForgeStore((s) => s.emergencyDrill);
  const bodyClearanceConfig = useHabiForgeStore((s) => s.bodyClearanceConfig);
  const editorTool = useHabiForgeStore((s) => s.editorTool);
  const customZoneDraft = useHabiForgeStore((s) => s.customZoneDraft);

  const userAdjustedCamRef = useRef(false);
  const measuredOnceRef = useRef(false);
  const lastFitKeyRef = useRef('');

  const selectItem = useHabiForgeStore((s) => s.selectItem);
  const selectZones = useHabiForgeStore((s) => s.selectZones);
  const toggleZoneSelection = useHabiForgeStore((s) => s.toggleZoneSelection);
  const setHoveredId = useHabiForgeStore((s) => s.setHoveredId);
  const setEditorTool = useHabiForgeStore((s) => s.setEditorTool);
  const setDragPaletteZoneType = useHabiForgeStore((s) => s.setDragPaletteZoneType);
  const pushHistorySnapshot = useHabiForgeStore((s) => s.pushHistorySnapshot);
  const moveZonesBatch = useHabiForgeStore((s) => s.moveZonesBatch);
  const updateZone = useHabiForgeStore((s) => s.updateZone);
  const addZone = useHabiForgeStore((s) => s.addZone);
  const addCustomZone = useHabiForgeStore((s) => s.addCustomZone);
  const moveModule = useHabiForgeStore((s) => s.moveModule);
  const updateModule = useHabiForgeStore((s) => s.updateModule);
  const addModuleAt = useHabiForgeStore((s) => s.addModuleAt);
  const connectModules = useHabiForgeStore((s) => s.connectModules);
  const duplicateZones = useHabiForgeStore((s) => s.duplicateZones);
  const rotateSelectedZones = useHabiForgeStore((s) => s.rotateSelectedZones);
  const toggleZonesLock = useHabiForgeStore((s) => s.toggleZonesLock);
  const deleteZones = useHabiForgeStore((s) => s.deleteZones);
  const swapZones = useHabiForgeStore((s) => s.swapZones);
  const toggleHatchBlocked = useHabiForgeStore((s) => s.toggleHatchBlocked);

  const [interaction, setInteraction] = useState<DragInteraction | null>(null);
  const [guides, setGuides] = useState<AlignmentGuide2D[]>([]);
  const [liveValidity, setLiveValidity] = useState<{
    zoneId: string;
    result: Zone2DValidationResult;
    dims: Vec3;
    pos: Vec3;
  } | null>(null);
  const [dropPreview, setDropPreview] = useState<{
    type: keyof typeof ZONE_META;
    x: number;
    z: number;
    dims: Vec3;
    result: Zone2DValidationResult;
  } | null>(null);
  const [dropToast, setDropToast] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [swapPrompt, setSwapPrompt] = useState<SwapPromptState | null>(null);

  const sevMap = useMemo(() => getZoneSeverityMap(validation), [validation]);
  const conflicts2D = useMemo(
    () => compute2DConflicts(layout, validation),
    [layout, validation]
  );

  const previewCandidate = useMemo(
    () => optimizationCandidates.find((c) => c.id === previewCandidateId) || null,
    [optimizationCandidates, previewCandidateId]
  );

  const crewAvatars2D = useMemo(
    () => (activeSimTool === 'crew_day' ? sampleCrewAvatarsAtHour(layout, crewDayHour) : []),
    [activeSimTool, layout, crewDayHour]
  );

  const clearance2D = useMemo(
    () =>
      activeSimTool === 'body_clearance'
        ? runBodyClearanceCheck(layout, {
            label: 'Envelope',
            widthM: bodyClearanceConfig.widthM,
            depthM: bodyClearanceConfig.depthM,
            heightM: bodyClearanceConfig.heightM,
          })
        : null,
    [activeSimTool, layout, bodyClearanceConfig]
  );

  const breakTestEval = useMemo(
    () =>
      activeSimTool === 'break_test' ? evaluateBreakTest(layout, breakTestFocusHatchId) : null,
    [activeSimTool, layout, breakTestFocusHatchId]
  );

  const breakTestActiveVal =
    activeSimTool === 'break_test'
      ? breakTestPreviewFix
        ? breakTestPreviewFix.afterFixWhileBlockedStats.validation
        : breakTestEval?.blocked.validation || null
      : null;

  const breakTestCutoffZoneIds = useMemo(() => {
    const set = new Set<string>();
    if (!breakTestActiveVal) return set;
    for (const ep of breakTestActiveVal.exitPaths) {
      if (!ep.reachable) set.add(ep.zoneId);
    }
    return set;
  }, [breakTestActiveVal]);

  const breakTestSimulatedBlockedIds = useMemo(
    () => new Set(breakTestEval?.activeBlockedHatchIds || []),
    [breakTestEval]
  );

  useEffect(() => {
    if (editorTool !== 'connect') {
      setConnectSourceModId(null);
    }
  }, [editorTool]);

  // Measure container size cleanly via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 20 && r.height > 20) {
        measuredOnceRef.current = true;
        setViewSize({ width: Math.round(r.width), height: Math.round(r.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitToScreen = useCallback(() => {
    const el = containerRef.current;
    const width = el?.clientWidth || viewSize.width || 960;
    const height = el?.clientHeight || viewSize.height || 560;
    userAdjustedCamRef.current = false;
    if (layout.modules.length === 0) {
      setCam({ cx: 0, cz: 0, pxPerMeter: compact ? 16 : 38 });
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const m of layout.modules) {
      const yaw = m.rotation[1] || 0;
      const cos = Math.abs(Math.cos(yaw));
      const sin = Math.abs(Math.sin(yaw));
      const localHalfZ = m.shape === 'node' ? m.length / 2 : m.radius;
      const halfX = (m.length / 2) * cos + localHalfZ * sin;
      const halfZ = (m.length / 2) * sin + localHalfZ * cos;
      minX = Math.min(minX, m.position[0] - halfX);
      maxX = Math.max(maxX, m.position[0] + halfX);
      minZ = Math.min(minZ, m.position[2] - halfZ);
      maxZ = Math.max(maxZ, m.position[2] + halfZ);
    }
    for (const h of layout.hatches) {
      minX = Math.min(minX, h.position[0] - 0.5);
      maxX = Math.max(maxX, h.position[0] + 0.5);
      minZ = Math.min(minZ, h.position[2] - 0.5);
      maxZ = Math.max(maxZ, h.position[2] + 0.5);
    }
    const pad = compact ? 1.8 : 3.8;
    const spanX = Math.max(5, maxX - minX + pad);
    const spanZ = Math.max(3.5, maxZ - minZ + pad);
    const px = Math.max(8, Math.min(72, Math.min(width / spanX, height / spanZ)));
    setCam({
      cx: (minX + maxX) / 2,
      cz: (minZ + maxZ) / 2,
      pxPerMeter: Number(px.toFixed(1)),
    });
  }, [layout.modules, layout.hatches, viewSize.width, viewSize.height, compact]);

  useEffect(() => {
    const fitKey = `${layout.id}:${flyInTrigger}:${compact ? 'c' : 'f'}`;
    if (
      lastFitKeyRef.current !== fitKey ||
      (!userAdjustedCamRef.current && measuredOnceRef.current)
    ) {
      lastFitKeyRef.current = fitKey;
      fitToScreen();
    }
  }, [layout.id, flyInTrigger, viewSize.width, viewSize.height, fitToScreen, compact]);

  useEffect(() => {
    const onFit = () => fitToScreen();
    const onCancel = () => {
      setContextMenu(null);
      setSwapPrompt(null);
      setGuides([]);
      setLiveValidity(null);
      setDropPreview(null);
      setInteraction(null);
      setConnectSourceModId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        setSpaceDown(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceDown(false);
    };
    window.addEventListener('habiforge:fit2d', onFit);
    window.addEventListener('habiforge:cancel2d', onCancel);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('habiforge:fit2d', onFit);
      window.removeEventListener('habiforge:cancel2d', onCancel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [fitToScreen]);

  useEffect(() => {
    if (!dropToast) return;
    const t = window.setTimeout(() => setDropToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [dropToast]);

  useEffect(() => {
    if (compact) return;
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      userAdjustedCamRef.current = true;
      setCam((prev) => {
        const wx = prev.cx + (sx - rect.width / 2) / prev.pxPerMeter;
        const wz = prev.cz + (sy - rect.height / 2) / prev.pxPerMeter;
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        const nextPx = Math.max(10, Math.min(115, prev.pxPerMeter * factor));
        const nextCx = wx - (sx - rect.width / 2) / nextPx;
        const nextCz = wz - (sy - rect.height / 2) / nextPx;
        return { cx: nextCx, cz: nextCz, pxPerMeter: nextPx };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [compact]);

  const worldToScreen = useCallback(
    (wx: number, wz: number): [number, number] => [
      viewSize.width / 2 + (wx - cam.cx) * cam.pxPerMeter,
      viewSize.height / 2 + (wz - cam.cz) * cam.pxPerMeter,
    ],
    [cam, viewSize]
  );

  const screenToWorld = useCallback(
    (sx: number, sy: number): [number, number] => [
      cam.cx + (sx - viewSize.width / 2) / cam.pxPerMeter,
      cam.cz + (sy - viewSize.height / 2) / cam.pxPerMeter,
    ],
    [cam, viewSize]
  );

  const snapCoord = useCallback(
    (v: number) => (snapEnabled ? Math.round(v / 0.25) * 0.25 : Math.round(v / 0.05) * 0.05),
    [snapEnabled]
  );

  // CAD Dual-Scale Engineering Grid lines in screen pixels
  const gridData = useMemo(() => {
    const halfW = viewSize.width / 2 / cam.pxPerMeter;
    const halfH = viewSize.height / 2 / cam.pxPerMeter;
    const minX = Math.floor(cam.cx - halfW - 1);
    const maxX = Math.ceil(cam.cx + halfW + 1);
    const minZ = Math.floor(cam.cz - halfH - 1);
    const maxZ = Math.ceil(cam.cz + halfH + 1);

    const minorLines: number[][] = [];
    const majorLines: number[][] = [];
    const rulerXTicks: { xPx: number; label: string }[] = [];
    const rulerZTicks: { yPx: number; label: string }[] = [];

    const showMinor = !compact && cam.pxPerMeter >= 26;
    const minorStep = 0.25;
    if (showMinor) {
      for (let x = minX; x <= maxX; x += minorStep) {
        if (Math.abs(x - Math.round(x)) < 0.01) continue;
        const [sx] = worldToScreen(x, 0);
        minorLines.push([sx, 0, sx, viewSize.height]);
      }
      for (let z = minZ; z <= maxZ; z += minorStep) {
        if (Math.abs(z - Math.round(z)) < 0.01) continue;
        const [, sy] = worldToScreen(0, z);
        minorLines.push([0, sy, viewSize.width, sy]);
      }
    }

    const majorStep = cam.pxPerMeter < 18 ? 2 : 1;
    for (let x = Math.ceil(minX / majorStep) * majorStep; x <= maxX; x += majorStep) {
      const [sx] = worldToScreen(x, 0);
      majorLines.push([sx, 0, sx, viewSize.height]);
      if (x % 2 === 0 && !compact) {
        rulerXTicks.push({ xPx: sx, label: `${x}m` });
      }
    }
    for (let z = Math.ceil(minZ / majorStep) * majorStep; z <= maxZ; z += majorStep) {
      const [, sy] = worldToScreen(0, z);
      majorLines.push([0, sy, viewSize.width, sy]);
      if (z % 2 === 0 && !compact) {
        rulerZTicks.push({ yPx: sy, label: `${z}m` });
      }
    }

    return { minorLines, majorLines, rulerXTicks, rulerZTicks };
  }, [cam, viewSize, worldToScreen, compact]);

  // Konva Stage Pointer Down
  const handleStageMouseDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    if (compact) return;
    setContextMenu(null);
    const stage = e.target.getStage();
    if (!stage) return;
    const ptr = stage.getPointerPosition();
    if (!ptr) return;

    const nativeEvt = e.evt as MouseEvent;
    const isMiddle = nativeEvt.button === 1;
    const isRight = nativeEvt.button === 2;
    if (isRight) return;

    if (isMiddle || spaceDown) {
      userAdjustedCamRef.current = true;
      setInteraction({
        mode: 'pan',
        startClientX: nativeEvt.clientX,
        startClientY: nativeEvt.clientY,
        startCx: cam.cx,
        startCz: cam.cz,
      });
      return;
    }

    const [wx, wz] = screenToWorld(ptr.x, ptr.y);
    const sx = snapCoord(wx);
    const sz = snapCoord(wz);

    if (editorTool === 'draw_module') {
      setInteraction({ mode: 'draw_module', startWx: sx, startWz: sz, curWx: sx, curWz: sz });
      return;
    }
    if (editorTool === 'draw_zone') {
      setInteraction({ mode: 'draw_zone', startWx: sx, startWz: sz, curWx: sx, curWz: sz });
      return;
    }
    if (editorTool === 'measure') {
      setInteraction({ mode: 'measure', ax: sx, az: sz, bx: sx, bz: sz });
      return;
    }

    // Clicked blank stage background -> marquee box select
    if (e.target === stage) {
      setInteraction({
        mode: 'marquee',
        startWx: wx,
        startWz: wz,
        curWx: wx,
        curWz: wz,
        additive: Boolean(nativeEvt.shiftKey),
      });
    }
  };

  const handleStageMove = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    if (compact) return;
    const stage = e.target.getStage();
    const ptr = stage?.getPointerPosition();
    if (ptr) {
      const [wx, wz] = screenToWorld(ptr.x, ptr.y);
      setCursorWorld({ x: Number(wx.toFixed(2)), z: Number(wz.toFixed(2)) });
    }
    if (!interaction || !ptr) return;

    const nativeEvt = e.evt as MouseEvent;
    if (interaction.mode === 'pan') {
      const dxPx = nativeEvt.clientX - interaction.startClientX;
      const dyPx = nativeEvt.clientY - interaction.startClientY;
      setCam((prev) => ({
        ...prev,
        cx: interaction.startCx - dxPx / prev.pxPerMeter,
        cz: interaction.startCz - dyPx / prev.pxPerMeter,
      }));
      return;
    }

    const [wx, wz] = screenToWorld(ptr.x, ptr.y);
    const snX = snapCoord(wx);
    const snZ = snapCoord(wz);

    if (interaction.mode === 'draw_module' || interaction.mode === 'draw_zone') {
      setInteraction({ ...interaction, curWx: snX, curWz: snZ });
      return;
    }

    if (interaction.mode === 'measure') {
      setInteraction({ ...interaction, bx: snX, bz: snZ });
      return;
    }

    if (interaction.mode === 'marquee') {
      setInteraction({ ...interaction, curWx: wx, curWz: wz });
      return;
    }

    if (interaction.mode === 'move_module') {
      const distPx = Math.hypot(
        nativeEvt.clientX - interaction.startClientX,
        nativeEvt.clientY - interaction.startClientY
      );
      if (!interaction.hasMoved && distPx < 3) return;
      if (!interaction.hasMoved) pushHistorySnapshot();
      setInteraction({ ...interaction, hasMoved: true });
      moveModule(
        interaction.moduleId,
        [snapCoord(wx + interaction.offsetX), 0, snapCoord(wz + interaction.offsetZ)],
        false
      );
      return;
    }

    if (interaction.mode === 'resize_module') {
      const mod = layout.modules.find((m) => m.id === interaction.moduleId);
      if (!mod) return;
      if (!interaction.hasResized) pushHistorySnapshot();
      setInteraction({ ...interaction, hasResized: true });
      const dx = wx - mod.position[0];
      const dz = wz - mod.position[2];
      const cos = Math.cos(interaction.yaw);
      const sin = Math.sin(interaction.yaw);
      const localX = Math.abs(dx * cos - dz * sin);
      const localZ = Math.abs(dx * sin + dz * cos);
      const nextLen = Math.max(2.4, Math.min(16, Number((snapCoord(localX * 2)).toFixed(2))));
      const nextRad = Math.max(1.3, Math.min(4.2, Number((snapCoord(localZ)).toFixed(2))));
      updateModule(mod.id, { length: nextLen, radius: nextRad }, false);
      return;
    }

    if (interaction.mode === 'move_zone') {
      const primary = layout.zones.find((z) => z.id === interaction.primaryId);
      if (!primary) return;

      const distPx = Math.hypot(
        nativeEvt.clientX - interaction.startClientX,
        nativeEvt.clientY - interaction.startClientY
      );
      if (!interaction.hasMoved) {
        if (distPx < 3) return;
        pushHistorySnapshot();
      }

      const rawX = wx + interaction.offsetX;
      const rawZ = wz + interaction.offsetZ;
      const dragIds = Object.keys(interaction.initialZones);
      const isSingle = dragIds.length === 1;

      const snapped = isSingle
        ? snapZonePosition2D(rawX, rawZ, primary.dimensions, primary.rotation[1] || 0, layout, {
            snapEnabled,
            gridStep: 0.25,
            excludeIds: dragIds,
          })
        : {
            x: Number(snapCoord(rawX).toFixed(2)),
            z: Number(snapCoord(rawZ).toFixed(2)),
            guides: [] as AlignmentGuide2D[],
          };

      const startPrimary = interaction.initialZones[interaction.primaryId];
      const dx = snapped.x - startPrimary.position[0];
      const dz = snapped.z - startPrimary.position[2];

      const updates = dragIds.map((id) => {
        const init = interaction.initialZones[id];
        return {
          id,
          position: [
            Number((init.position[0] + dx).toFixed(2)),
            init.position[1],
            Number((init.position[2] + dz).toFixed(2)),
          ] as Vec3,
        };
      });

      const primaryPos: Vec3 = [snapped.x, primary.position[1], snapped.z];
      const val = validateZoneCandidate2D(
        primary,
        primaryPos,
        primary.dimensions,
        primary.rotation[1] || 0,
        layout,
        dragIds
      );

      setGuides(snapped.guides);
      setLiveValidity({
        zoneId: primary.id,
        result: val,
        dims: primary.dimensions,
        pos: primaryPos,
      });
      setInteraction({ ...interaction, hasMoved: true });
      moveZonesBatch(updates, false);
      return;
    }

    if (interaction.mode === 'resize_zone') {
      const zone = layout.zones.find((z) => z.id === interaction.zoneId);
      if (!zone) return;
      if (!interaction.hasResized) pushHistorySnapshot();

      const dx = wx - interaction.oppWorldX;
      const dz = wz - interaction.oppWorldZ;
      const cos = Math.cos(interaction.yaw);
      const sin = Math.sin(interaction.yaw);
      const localSpanX = dx * cos - dz * sin;
      const localSpanZ = dx * sin + dz * cos;

      const step = snapEnabled ? 0.1 : 0.05;
      const newL = Math.max(
        0.6,
        Math.min(6.0, Number((Math.round((interaction.sxSign * localSpanX) / step) * step).toFixed(2)))
      );
      const newW = Math.max(
        0.6,
        Math.min(6.0, Number((Math.round((interaction.szSign * localSpanZ) / step) * step).toFixed(2)))
      );

      const halfLx = interaction.sxSign * (newL / 2);
      const halfLz = interaction.szSign * (newW / 2);
      const newCx = Number((interaction.oppWorldX + halfLx * cos + halfLz * sin).toFixed(2));
      const newCz = Number((interaction.oppWorldZ - halfLx * sin + halfLz * cos).toFixed(2));

      const nextPos: Vec3 = [newCx, interaction.startPos[1], newCz];
      const nextDims: Vec3 = [newL, interaction.height, newW];
      const val = validateZoneCandidate2D(zone, nextPos, nextDims, interaction.yaw, layout, [zone.id]);

      setLiveValidity({ zoneId: zone.id, result: val, dims: nextDims, pos: nextPos });
      setInteraction({ ...interaction, hasResized: true });
      updateZone(zone.id, { position: nextPos, dimensions: nextDims }, false);
    }
  };

  const handleStageMouseUp = () => {
    if (!interaction) return;

    if (interaction.mode === 'draw_module') {
      const lenX = Math.abs(interaction.curWx - interaction.startWx);
      const lenZ = Math.abs(interaction.curWz - interaction.startWz);
      if (lenX >= 1.8 && lenZ >= 1.8) {
        const cx = (interaction.startWx + interaction.curWx) * 0.5;
        const cz = (interaction.startWz + interaction.curWz) * 0.5;
        const rotV = lenZ > lenX * 1.15;
        addModuleAt({
          shape: Math.abs(lenX - lenZ) < 0.6 && lenX < 4.5 ? 'node' : 'cylinder',
          position: [cx, 0, cz],
          length: rotV ? lenZ : lenX,
          radius: (rotV ? lenX : lenZ) * 0.5,
          rotationY: rotV ? Number((Math.PI / 2).toFixed(3)) : 0,
        });
        setEditorTool('select');
      }
    } else if (interaction.mode === 'draw_zone') {
      const lenX = Math.abs(interaction.curWx - interaction.startWx);
      const lenZ = Math.abs(interaction.curWz - interaction.startWz);
      if (lenX >= 0.6 && lenZ >= 0.6) {
        const cx = (interaction.startWx + interaction.curWx) * 0.5;
        const cz = (interaction.startWz + interaction.curWz) * 0.5;
        addCustomZone({
          name: customZoneDraft.name || 'Custom Zone',
          type: customZoneDraft.type,
          color: customZoneDraft.color,
          noiseClass: customZoneDraft.noiseClass,
          dimensions: [
            Math.max(0.7, Math.min(6, lenX)),
            customZoneDraft.dimensions[1] || 1.8,
            Math.max(0.7, Math.min(5, lenZ)),
          ],
          position: [cx, 0, cz],
        });
        setEditorTool('select');
      }
    } else if (interaction.mode === 'measure') {
      const d = Math.hypot(interaction.bx - interaction.ax, interaction.bz - interaction.az);
      if (d >= 0.2) {
        setMeasurements((prev) => [
          ...prev.slice(-5),
          {
            id: `meas-${Date.now().toString(36)}`,
            ax: interaction.ax,
            az: interaction.az,
            bx: interaction.bx,
            bz: interaction.bz,
          },
        ]);
      }
    } else if (interaction.mode === 'marquee') {
      const minX = Math.min(interaction.startWx, interaction.curWx);
      const maxX = Math.max(interaction.startWx, interaction.curWx);
      const minZ = Math.min(interaction.startWz, interaction.curWz);
      const maxZ = Math.max(interaction.startWz, interaction.curWz);
      if (Math.hypot(maxX - minX, maxZ - minZ) > 0.15) {
        const hits = layout.zones
          .filter((z) => {
            if (hiddenZoneTypes[z.type]) return false;
            const hx = z.dimensions[0] / 2;
            const hz = z.dimensions[2] / 2;
            return (
              z.position[0] + hx >= minX &&
              z.position[0] - hx <= maxX &&
              z.position[2] + hz >= minZ &&
              z.position[2] - hz <= maxZ
            );
          })
          .map((z) => z.id);
        selectZones(interaction.additive ? Array.from(new Set([...selectedZoneIds, ...hits])) : hits);
      } else if (!interaction.additive) {
        selectItem(null, null);
      }
    } else if (
      interaction.mode === 'move_zone' &&
      interaction.hasMoved &&
      Object.keys(interaction.initialZones).length === 1 &&
      liveValidity &&
      liveValidity.result.overlappingZoneIds.length > 0
    ) {
      const targetId = liveValidity.result.overlappingZoneIds[0];
      const movedZone = layout.zones.find((z) => z.id === interaction.primaryId);
      const targetZone = layout.zones.find((z) => z.id === targetId);
      const init = interaction.initialZones[interaction.primaryId];
      if (movedZone && targetZone && !targetZone.locked && init) {
        setSwapPrompt({
          movedId: movedZone.id,
          movedName: movedZone.name,
          targetId: targetZone.id,
          targetName: targetZone.name,
          prevPos: init.position,
          prevModuleId: init.moduleId,
        });
      }
    }

    setInteraction(null);
    setGuides([]);
    setLiveValidity(null);
  };

  // Start dragging a module
  const handleModuleMouseDown = (
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
    mod: HabitatModule
  ) => {
    if (compact) return;
    const nativeEvt = e.evt as MouseEvent;
    if (spaceDown || nativeEvt.button === 1 || nativeEvt.button === 2) return;
    if (editorTool === 'draw_zone' || editorTool === 'measure' || editorTool === 'draw_module') {
      return; // Let stage draw inside the module smoothly!
    }
    e.cancelBubble = true;
    setContextMenu(null);

    if (editorTool === 'connect') {
      if (!connectSourceModId) {
        setConnectSourceModId(mod.id);
        selectItem(mod.id, 'module');
      } else if (connectSourceModId !== mod.id) {
        connectModules(connectSourceModId, mod.id);
        setConnectSourceModId(null);
      }
      return;
    }

    selectItem(mod.id, 'module');
    if (editorTool === 'rotate') {
      updateModule(mod.id, {
        rotation: [0, Number((((mod.rotation[1] || 0) + Math.PI / 2) % (Math.PI * 2)).toFixed(3)), 0],
      });
      return;
    }

    const ptr = e.target.getStage()?.getPointerPosition();
    if (!ptr) return;
    const [wx, wz] = screenToWorld(ptr.x, ptr.y);
    setInteraction({
      mode: 'move_module',
      moduleId: mod.id,
      offsetX: mod.position[0] - wx,
      offsetZ: mod.position[2] - wz,
      startClientX: nativeEvt.clientX,
      startClientY: nativeEvt.clientY,
      hasMoved: false,
    });
  };

  // Start dragging a zone
  const handleZoneMouseDown = (
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
    zone: HabitatZone
  ) => {
    if (compact) return;
    const nativeEvt = e.evt as MouseEvent;
    if (spaceDown || nativeEvt.button === 1) return;
    if (editorTool === 'draw_module' || editorTool === 'draw_zone' || editorTool === 'measure') {
      return;
    }
    if (nativeEvt.button === 2) {
      e.cancelBubble = true;
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect) {
        selectItem(zone.id, 'zone');
        setContextMenu({
          zoneId: zone.id,
          x: Math.min(rect.width - 190, Math.max(8, nativeEvt.clientX - rect.left)),
          y: Math.min(rect.height - 170, Math.max(8, nativeEvt.clientY - rect.top)),
        });
      }
      return;
    }
    if (nativeEvt.button !== 0) return;

    e.cancelBubble = true;
    setContextMenu(null);
    setSwapPrompt(null);

    if (nativeEvt.shiftKey) {
      toggleZoneSelection(zone.id);
      return;
    }

    const alreadyMulti = selectedZoneIds.includes(zone.id);
    const activeIds = alreadyMulti && selectedZoneIds.length > 1 ? selectedZoneIds : [zone.id];
    if (!alreadyMulti) selectItem(zone.id, 'zone');

    const unlocked = layout.zones.filter((z) => activeIds.includes(z.id) && !z.locked);
    if (unlocked.length === 0) {
      setDropToast(`${zone.name} is locked. Right-click to unlock.`);
      return;
    }

    if (editorTool === 'rotate') {
      rotateSelectedZones(unlocked.map((z) => z.id));
      return;
    }

    const ptr = e.target.getStage()?.getPointerPosition();
    if (!ptr) return;
    const [wx, wz] = screenToWorld(ptr.x, ptr.y);
    const initialZones: Record<string, { position: Vec3; moduleId: string }> = {};
    for (const item of unlocked) {
      initialZones[item.id] = { position: [...item.position], moduleId: item.moduleId };
    }
    setInteraction({
      mode: 'move_zone',
      primaryId: zone.id,
      offsetX: zone.position[0] - wx,
      offsetZ: zone.position[2] - wz,
      startClientX: nativeEvt.clientX,
      startClientY: nativeEvt.clientY,
      hasMoved: false,
      initialZones,
    });
  };

  // Drag-and-drop from Left Sidebar Zone Palette
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (compact) return;
    const zType = dragPaletteZoneType;
    if (!zType || !containerRef.current) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';

    const rect = containerRef.current.getBoundingClientRect();
    const [wx, wz] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const meta = ZONE_META[zType];
    const dims: Vec3 = [...meta.defaultDimensions];
    const snapped = snapZonePosition2D(wx, wz, dims, 0, layout, { snapEnabled, gridStep: 0.25 });
    const probe: HabitatZone = {
      id: '__drop_probe__',
      name: meta.label,
      type: zType,
      moduleId: layout.modules[0]?.id || '',
      position: [snapped.x, 0, snapped.z],
      rotation: [0, 0, 0],
      dimensions: dims,
      volume: Number((dims[0] * dims[1] * dims[2]).toFixed(2)),
      noiseClass: meta.noiseClass,
    };
    const result = validateZoneCandidate2D(probe, [snapped.x, 0, snapped.z], dims, 0, layout);
    setGuides(snapped.guides);
    setDropPreview({ type: zType, x: snapped.x, z: snapped.z, dims, result });
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (compact || !containerRef.current) return;
    e.preventDefault();
    const fallbackType = e.dataTransfer.getData('text/plain') as keyof typeof ZONE_META | '';
    const zType = dragPaletteZoneType || (fallbackType && ZONE_META[fallbackType] ? fallbackType : null);
    if (!zType) {
      setDropPreview(null);
      setGuides([]);
      return;
    }

    const rect = containerRef.current.getBoundingClientRect();
    const [wx, wz] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const meta = ZONE_META[zType];
    const dims: Vec3 = [...meta.defaultDimensions];
    const snapped = snapZonePosition2D(wx, wz, dims, 0, layout, { snapEnabled, gridStep: 0.25 });
    const probe: HabitatZone = {
      id: '__drop_probe__',
      name: meta.label,
      type: zType,
      moduleId: layout.modules[0]?.id || '',
      position: [snapped.x, 0, snapped.z],
      rotation: [0, 0, 0],
      dimensions: dims,
      volume: Number((dims[0] * dims[1] * dims[2]).toFixed(2)),
      noiseClass: meta.noiseClass,
    };
    const result = validateZoneCandidate2D(probe, [snapped.x, 0, snapped.z], dims, 0, layout);
    if (!result.valid) {
      setDropToast(`Cannot place ${meta.shortLabel}: ${result.reason}`);
    } else {
      addZone(zType, result.moduleId, [snapped.x, 0, snapped.z]);
    }
    setDragPaletteZoneType(null);
    setDropPreview(null);
    setGuides([]);
  };

  const px = cam.pxPerMeter;
  const singleSelectedZone =
    selectedZoneIds.length === 1
      ? layout.zones.find((z) => z.id === selectedZoneIds[0])
      : selectedKind === 'zone' && selectedId
      ? layout.zones.find((z) => z.id === selectedId)
      : undefined;

  const singleSelectedModule =
    selectedKind === 'module' && selectedId
      ? layout.modules.find((m) => m.id === selectedId)
      : undefined;

  const contextZone = contextMenu
    ? layout.zones.find((z) => z.id === contextMenu.zoneId)
    : undefined;

  const swapHighlightId =
    interaction?.mode === 'move_zone' &&
    Object.keys(interaction.initialZones).length === 1 &&
    liveValidity &&
    liveValidity.result.overlappingZoneIds.length > 0
      ? liveValidity.result.overlappingZoneIds[0]
      : null;

  const originScreen = worldToScreen(0, 0);
  const scaleBarMeters = cam.pxPerMeter >= 30 ? 2 : 5;
  const scaleBarPx = scaleBarMeters * px;

  const stageCursor =
    spaceDown || interaction?.mode === 'pan'
      ? 'grabbing'
      : editorTool === 'draw_module' || editorTool === 'draw_zone' || editorTool === 'measure'
      ? 'crosshair'
      : editorTool === 'connect'
      ? 'pointer'
      : 'default';

  return (
    <div
      ref={containerRef}
      onDragOver={handleDragOver}
      onDragLeave={() => {
        setDropPreview(null);
        setGuides([]);
      }}
      onDrop={handleDrop}
      onContextMenu={(e) => e.preventDefault()}
      style={{ cursor: stageCursor }}
      className="relative w-full h-full bg-[#0C0E11] select-none overflow-hidden"
    >
      <Stage
        width={viewSize.width}
        height={viewSize.height}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMove}
        onMouseUp={handleStageMouseUp}
        onMouseLeave={handleStageMouseUp}
      >
        {/* LAYER 1: Aerospace CAD Engineering Grid & Datum Axes */}
        <Layer listening={false}>
          {showGrid && (
            <>
              {gridData.minorLines.map((pts, i) => (
                <Line key={`min-${i}`} points={pts} stroke="#16191D" strokeWidth={1} />
              ))}
              {gridData.majorLines.map((pts, i) => (
                <Line key={`maj-${i}`} points={pts} stroke="#20252C" strokeWidth={1} />
              ))}
            </>
          )}

          {/* Origin Datum Crosshair (0, 0) */}
          {!compact && (
            <>
              <Line
                points={[originScreen[0] - 10, originScreen[1], originScreen[0] + 10, originScreen[1]]}
                stroke="#3C444F"
                strokeWidth={1}
              />
              <Line
                points={[originScreen[0], originScreen[1] - 10, originScreen[0], originScreen[1] + 10]}
                stroke="#3C444F"
                strokeWidth={1}
              />
            </>
          )}

          {/* Top & Left Coordinate Margin Rulers */}
          {!compact && showGrid && (
            <>
              <Rect x={0} y={0} width={viewSize.width} height={18} fill="#0F1115" opacity={0.92} />
              <Rect x={0} y={0} width={28} height={viewSize.height} fill="#0F1115" opacity={0.92} />
              {gridData.rulerXTicks.map((t, idx) => (
                <Group key={`rx-${idx}`}>
                  <Line points={[t.xPx, 13, t.xPx, 18]} stroke="#4B525E" strokeWidth={1} />
                  <Text
                    x={t.xPx + 2}
                    y={3}
                    text={t.label}
                    fontSize={9}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill="#6E7480"
                  />
                </Group>
              ))}
              {gridData.rulerZTicks.map((t, idx) => (
                <Group key={`rz-${idx}`}>
                  <Line points={[23, t.yPx, 28, t.yPx]} stroke="#4B525E" strokeWidth={1} />
                  <Text
                    x={2}
                    y={t.yPx - 5}
                    text={t.label}
                    fontSize={9}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill="#6E7480"
                  />
                </Group>
              ))}
            </>
          )}
        </Layer>

        {/* LAYER 2: Modules, Inner Decks, Corridors & CAD Dimensions */}
        <Layer>
          {layout.modules.map((mod) => {
            const [cx, cz] = worldToScreen(mod.position[0], mod.position[2]);
            const deg = -((mod.rotation[1] || 0) * 180) / Math.PI;
            const widthWorld = mod.shape === 'node' ? mod.length : mod.radius * 2;
            const lenPx = mod.length * px;
            const widPx = widthWorld * px;
            const wallPx = HABITAT_RULES.hullWallThicknessM * px;
            const corridorPx = HABITAT_RULES.minCorridorWidthM * px;
            const isSel = selectedId === mod.id || connectSourceModId === mod.id;
            const innerWidthM = Math.max(0.4, (mod.radius - HABITAT_RULES.hullWallThicknessM) * 2);

            return (
              <Group
                key={mod.id}
                x={cx}
                y={cz}
                rotation={deg}
                onMouseDown={(e) => handleModuleMouseDown(e, mod)}
              >
                {/* Outer Pressure Shell */}
                <Rect
                  x={-lenPx / 2}
                  y={-widPx / 2}
                  width={lenPx}
                  height={widPx}
                  cornerRadius={mod.shape === 'node' ? 4 : Math.min(8, widPx * 0.14)}
                  fill="#171B20"
                  stroke={isSel ? '#C8B88A' : connectSourceModId ? '#8A9A6B' : '#4E5662'}
                  strokeWidth={isSel ? 2 : 1.5}
                />

                {/* Inner Habitable Bulkhead Outline */}
                <Rect
                  x={-lenPx / 2 + wallPx}
                  y={-widPx / 2 + wallPx}
                  width={Math.max(4, lenPx - wallPx * 2)}
                  height={Math.max(4, widPx - wallPx * 2)}
                  cornerRadius={mod.shape === 'node' ? 2 : 4}
                  stroke="#2C323B"
                  strokeWidth={1}
                  dash={[5, 4]}
                  listening={false}
                />

                {/* Centerline Datum Axis */}
                <Line
                  points={[-lenPx / 2, 0, lenPx / 2, 0]}
                  stroke="#2D333B"
                  strokeWidth={1}
                  dash={[8, 4, 2, 4]}
                  listening={false}
                />

                {/* Longitudinal Crew Translation Corridor */}
                {mod.shape === 'cylinder' && (
                  <Rect
                    x={-lenPx / 2 + wallPx}
                    y={-corridorPx / 2}
                    width={Math.max(4, lenPx - wallPx * 2)}
                    height={corridorPx}
                    fill="#1D2228"
                    opacity={0.75}
                    stroke="#2E3640"
                    strokeWidth={0.75}
                    dash={[4, 4]}
                    listening={false}
                  />
                )}

                {/* CAD Dimension Leader Line & Module Label */}
                {!compact && (showLabels || showMeasurements || isSel) && (
                  <Text
                    x={-lenPx / 2 + 4}
                    y={-widPx / 2 - 15}
                    text={
                      showMeasurements || isSel
                        ? `${mod.name} (${mod.length.toFixed(1)}×${innerWidthM.toFixed(2)}m)`
                        : mod.name
                    }
                    fontSize={10}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill={isSel ? '#C8B88A' : '#8E949E'}
                    listening={false}
                  />
                )}

                {/* Module Resize Handle (Bottom-Right Corner when Selected) */}
                {!compact && isSel && (
                  <Rect
                    x={lenPx / 2 - 5}
                    y={widPx / 2 - 5}
                    width={10}
                    height={10}
                    cornerRadius={2}
                    fill="#C8B88A"
                    stroke="#0C0E11"
                    strokeWidth={1.5}
                    onMouseDown={(e) => {
                      e.cancelBubble = true;
                      setInteraction({
                        mode: 'resize_module',
                        moduleId: mod.id,
                        hasResized: false,
                        yaw: mod.rotation[1] || 0,
                      });
                    }}
                  />
                )}
              </Group>
            );
          })}
        </Layer>

        {/* LAYER 3: Overlays (Noise, Break Test Routes, Emergency Routes, Body Clearance, Optimizer Ghosts) */}
        <Layer listening={false}>
          {/* Noise Acoustic Gradient */}
          {noiseHeatmap &&
            layout.zones
              .filter((z) => z.noiseClass === 'loud' || z.noiseClass === 'moderate')
              .map((z) => {
                const [zx, zz] = worldToScreen(z.position[0], z.position[2]);
                const col = z.noiseClass === 'loud' ? '#D0675A' : '#C99A4B';
                return (
                  <Group key={`noise-${z.id}`}>
                    <Circle
                      x={zx}
                      y={zz}
                      radius={2.6 * px}
                      fill={col}
                      opacity={0.14}
                      stroke={col}
                      strokeWidth={1}
                    />
                  </Group>
                );
              })}

          {/* Conflict Connectors */}
          {!compact &&
            conflicts2D.map((c) => {
              const [ax, az] = worldToScreen(c.from[0], c.from[1]);
              const [bx, bz] = worldToScreen(c.to[0], c.to[1]);
              const col = c.severity === 'critical' ? '#D0675A' : '#C99A4B';
              return (
                <Group key={c.id}>
                  <Line points={[ax, az, bx, bz]} stroke={col} strokeWidth={1.5} dash={[4, 4]} />
                </Group>
              );
            })}

          {/* Exit Routes Overlay */}
          {emergencyMode &&
            validation.exitPaths
              .filter((ep) => ep.reachable && ep.pathPoints.length >= 2)
              .map((ep) => (
                <Line
                  key={`exit-${ep.zoneId}`}
                  points={ep.pathPoints.flatMap((p) => worldToScreen(p[0], p[2]))}
                  stroke={EXIT_HATCH_COLOR}
                  strokeWidth={2}
                  opacity={0.85}
                />
              ))}

          {/* Break Test Exit Paths & Preview Fix */}
          {activeSimTool === 'break_test' &&
            breakTestActiveVal?.exitPaths
              .filter((ep) => ep.reachable && ep.pathPoints.length >= 2)
              .map((ep) => (
                <Line
                  key={`bt-path-${ep.zoneId}`}
                  points={ep.pathPoints.flatMap((p) => worldToScreen(p[0], p[2]))}
                  stroke="#8A9A6B"
                  strokeWidth={2}
                  opacity={0.9}
                />
              ))}

          {activeSimTool === 'break_test' &&
            breakTestPreviewFix?.addedHatches.map((fh) => {
              const [fx, fz] = worldToScreen(fh.position[0], fh.position[2]);
              return (
                <Circle
                  key={`bt-fix-h-${fh.id}`}
                  x={fx}
                  y={fz}
                  radius={12}
                  fill="#48A878"
                  opacity={0.25}
                  stroke="#48A878"
                  strokeWidth={2}
                />
              );
            })}

          {/* Body Clearance Swept Route & Pinch Points */}
          {clearance2D && (
            <>
              {clearance2D.sweptRouteSegments.map((seg, i) => (
                <Line
                  key={`clr-seg-${i}`}
                  points={seg.flatMap((p) => worldToScreen(p[0], p[2]))}
                  stroke="#C8B88A"
                  strokeWidth={bodyClearanceConfig.widthM * px}
                  opacity={0.18}
                  lineCap="round"
                  lineJoin="round"
                />
              ))}
              {clearance2D.pinchPoints.map((pt, i) => {
                const [pxx, pxz] = worldToScreen(pt.position[0], pt.position[2]);
                return (
                  <Circle
                    key={`pinch-${i}`}
                    x={pxx}
                    y={pxz}
                    radius={7}
                    fill="#D0675A"
                    opacity={0.35}
                    stroke="#D0675A"
                    strokeWidth={1.5}
                  />
                );
              })}
            </>
          )}

          {/* Crew Day 24h Avatars */}
          {crewAvatars2D.map((av) => {
            const [ax, az] = worldToScreen(av.position[0], av.position[2]);
            return (
              <Circle
                key={av.crewIndex}
                x={ax}
                y={az}
                radius={6}
                fill={av.inSleep ? '#8A7E5A' : '#C8B88A'}
                stroke="#0C0E11"
                strokeWidth={1.5}
              />
            );
          })}

          {/* Optimizer Ghost Preview */}
          {previewCandidate &&
            previewCandidate.proposedLayout.zones
              .filter((z) => previewCandidate.changedZoneIds.includes(z.id))
              .map((z) => {
                const [zx, zz] = worldToScreen(z.position[0], z.position[2]);
                const wPx = z.dimensions[0] * px;
                const dPx = z.dimensions[2] * px;
                return (
                  <Rect
                    key={`ghost-${z.id}`}
                    x={zx}
                    y={zz}
                    width={wPx}
                    height={dPx}
                    offsetX={wPx / 2}
                    offsetY={dPx / 2}
                    rotation={-((z.rotation[1] || 0) * 180) / Math.PI}
                    fill="#C8B88A"
                    opacity={0.2}
                    stroke="#C8B88A"
                    strokeWidth={1.5}
                    dash={[4, 3]}
                  />
                );
              })}
        </Layer>

        {/* LAYER 4: Zones (Standard + Custom Name/Color) & Hatches */}
        <Layer>
          {layout.zones.map((z) => {
            if (hiddenZoneTypes[z.type]) return null;
            const meta = ZONE_META[z.type];
            const zoneColor = z.customColor || meta.color;
            const displayName = z.customLabel || z.name || meta.shortLabel;
            const sev = sevMap.get(z.id) || 'normal';
            const isCutoff = breakTestCutoffZoneIds.has(z.id);
            const isSel = selectedId === z.id || selectedZoneIds.includes(z.id);
            const isHov = hoveredId === z.id;
            const isSwapTarget = swapHighlightId === z.id;

            const [zx, zz] = worldToScreen(z.position[0], z.position[2]);
            const wPx = z.dimensions[0] * px;
            const dPx = z.dimensions[2] * px;
            const deg = -((z.rotation[1] || 0) * 180) / Math.PI;

            const strokeColor = isSwapTarget
              ? '#48A878'
              : isCutoff || sev === 'critical'
              ? '#D0675A'
              : sev === 'warning'
              ? '#C99A4B'
              : isSel
              ? '#ECEAE4'
              : isHov
              ? '#C8B88A'
              : zoneColor;

            return (
              <Group
                key={z.id}
                x={zx}
                y={zz}
                rotation={deg}
                onMouseDown={(e) => handleZoneMouseDown(e, z)}
                onMouseEnter={() => !compact && setHoveredId(z.id)}
                onMouseLeave={() => !compact && hoveredId === z.id && setHoveredId(null)}
              >
                <Rect
                  x={-wPx / 2}
                  y={-dPx / 2}
                  width={wPx}
                  height={dPx}
                  cornerRadius={2}
                  fill={isCutoff ? '#D0675A' : zoneColor}
                  opacity={isSel ? 0.34 : isCutoff ? 0.3 : 0.22}
                  stroke={strokeColor}
                  strokeWidth={isSel || isSwapTarget ? 2 : 1.25}
                />

                {/* Accent Stripe along Zone Spine */}
                <Rect
                  x={-wPx / 2 + 2}
                  y={-dPx / 2 + 2}
                  width={Math.max(4, wPx - 4)}
                  height={3}
                  fill={zoneColor}
                  opacity={0.9}
                  listening={false}
                />

                {/* Zone Name + Dimensions */}
                {!compact && showLabels && wPx >= 26 && (
                  <Text
                    x={-wPx / 2 + 4}
                    y={-10}
                    width={Math.max(12, wPx - 8)}
                    align="center"
                    text={displayName}
                    ellipsis
                    wrap="none"
                    fontSize={10}
                    fontStyle="bold"
                    fontFamily="Inter, system-ui, sans-serif"
                    fill="#ECEAE4"
                    listening={false}
                  />
                )}
                {!compact && (showMeasurements || isSel) && wPx >= 36 && dPx >= 24 && (
                  <Text
                    x={-wPx / 2 + 4}
                    y={3}
                    width={Math.max(12, wPx - 8)}
                    align="center"
                    text={`${z.dimensions[0].toFixed(1)}×${z.dimensions[2].toFixed(1)}m`}
                    fontSize={9}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill="#B8B3A6"
                    listening={false}
                  />
                )}
              </Group>
            );
          })}

          {/* Corner Resize Handles for Single Selected Zone */}
          {!compact &&
            singleSelectedZone &&
            !singleSelectedZone.locked &&
            (
              [
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1],
              ] as const
            ).map(([sxSign, szSign]) => {
              const yaw = singleSelectedZone.rotation[1] || 0;
              const cos = Math.cos(yaw);
              const sin = Math.sin(yaw);
              const lx = sxSign * (singleSelectedZone.dimensions[0] / 2);
              const lz = szSign * (singleSelectedZone.dimensions[2] / 2);
              const wx = singleSelectedZone.position[0] + lx * cos + lz * sin;
              const wz = singleSelectedZone.position[2] - lx * sin + lz * cos;
              const [hx, hz] = worldToScreen(wx, wz);

              return (
                <Rect
                  key={`zh-${sxSign}-${szSign}`}
                  x={hx - 4.5}
                  y={hz - 4.5}
                  width={9}
                  height={9}
                  cornerRadius={2}
                  fill="#ECEAE4"
                  stroke="#0C0E11"
                  strokeWidth={1.5}
                  onMouseDown={(e) => {
                    e.cancelBubble = true;
                    const oppLx = -sxSign * (singleSelectedZone.dimensions[0] / 2);
                    const oppLz = -szSign * (singleSelectedZone.dimensions[2] / 2);
                    setInteraction({
                      mode: 'resize_zone',
                      zoneId: singleSelectedZone.id,
                      sxSign,
                      szSign,
                      oppWorldX: singleSelectedZone.position[0] + oppLx * cos + oppLz * sin,
                      oppWorldZ: singleSelectedZone.position[2] - oppLx * sin + oppLz * cos,
                      yaw,
                      height: singleSelectedZone.dimensions[1],
                      hasResized: false,
                      startPos: [...singleSelectedZone.position],
                      startDims: [...singleSelectedZone.dimensions],
                    });
                  }}
                />
              );
            })}

          {/* Hatches & EVA Exits */}
          {layout.hatches.map((h) => {
            const [hx, hz] = worldToScreen(h.position[0], h.position[2]);
            const isDrillBlocked =
              (emergencyDrill.active && emergencyDrill.blockedHatchIds.includes(h.id)) ||
              (activeSimTool === 'break_test' && breakTestSimulatedBlockedIds.has(h.id));
            const isBlocked = Boolean(h.blocked) || isDrillBlocked;
            const isSpof = spofHighlightHatchIds.includes(h.id);
            const isSel = selectedId === h.id;
            const col = isBlocked ? '#D0675A' : h.isExit ? EXIT_HATCH_COLOR : '#98958C';

            return (
              <Group
                key={h.id}
                x={hx}
                y={hz}
                onMouseDown={(e) => {
                  if (compact) return;
                  e.cancelBubble = true;
                  if (activeSimTool === 'break_test') toggleHatchBlocked(h.id);
                  selectItem(h.id, 'hatch');
                }}
              >
                {(isSpof || isBlocked) && (
                  <Circle
                    x={0}
                    y={0}
                    radius={10}
                    stroke="#D0675A"
                    strokeWidth={1.5}
                    opacity={0.75}
                    listening={false}
                  />
                )}
                <Rect
                  x={-5}
                  y={-5}
                  width={10}
                  height={10}
                  cornerRadius={2}
                  fill="#0C0E11"
                  stroke={isSel ? '#ECEAE4' : col}
                  strokeWidth={2}
                />
                {isBlocked && (
                  <>
                    <Line points={[-3, -3, 3, 3]} stroke="#D0675A" strokeWidth={1.5} listening={false} />
                    <Line points={[3, -3, -3, 3]} stroke="#D0675A" strokeWidth={1.5} listening={false} />
                  </>
                )}
                {!compact && h.isExit && (
                  <Text
                    x={-16}
                    y={8}
                    width={32}
                    align="center"
                    text="EXIT"
                    fontSize={9}
                    fontStyle="bold"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill={isBlocked ? '#D0675A' : EXIT_HATCH_COLOR}
                    listening={false}
                  />
                )}
              </Group>
            );
          })}
        </Layer>

        {/* LAYER 5: CAD Tools Feedback (Guides, Measure Rulers, Draw Rubberbands, Marquee, Drop Ghost) */}
        <Layer listening={false}>
          {/* Alignment Snapping Guides */}
          {guides.map((g, i) => {
            const col =
              g.kind === 'wall' ? '#C99A4B' : g.kind === 'corridor' ? '#D0675A' : '#C8B88A';
            if (g.axis === 'x') {
              const [sx, sFrom] = worldToScreen(g.coord, g.from);
              const [, sTo] = worldToScreen(g.coord, g.to);
              return (
                <Line
                  key={`g-${i}`}
                  points={[sx, sFrom, sx, sTo]}
                  stroke={col}
                  strokeWidth={1.25}
                  dash={[4, 3]}
                />
              );
            }
            const [sFrom, sz] = worldToScreen(g.from, g.coord);
            const [sTo] = worldToScreen(g.to, g.coord);
            return (
              <Line
                key={`g-${i}`}
                points={[sFrom, sz, sTo, sz]}
                stroke={col}
                strokeWidth={1.25}
                dash={[4, 3]}
              />
            );
          })}

          {/* CAD Measurements */}
          {[
            ...measurements,
            ...(interaction?.mode === 'measure'
              ? [
                  {
                    id: 'live-measure',
                    ax: interaction.ax,
                    az: interaction.az,
                    bx: interaction.bx,
                    bz: interaction.bz,
                  },
                ]
              : []),
          ].map((m) => {
            const [ax, az] = worldToScreen(m.ax, m.az);
            const [bx, bz] = worldToScreen(m.bx, m.bz);
            const distM = Math.hypot(m.bx - m.ax, m.bz - m.az);
            const midX = (ax + bx) * 0.5;
            const midZ = (az + bz) * 0.5;
            return (
              <Group key={m.id}>
                <Line points={[ax, az, bx, bz]} stroke="#C8B88A" strokeWidth={1.75} dash={[5, 3]} />
                <Circle x={ax} y={az} radius={3.5} fill="#C8B88A" />
                <Circle x={bx} y={bz} radius={3.5} fill="#C8B88A" />
                <Rect
                  x={midX - 30}
                  y={midZ - 18}
                  width={60}
                  height={16}
                  cornerRadius={2}
                  fill="#15181C"
                  stroke="#C8B88A"
                  strokeWidth={1}
                />
                <Text
                  x={midX - 30}
                  y={midZ - 15}
                  width={60}
                  align="center"
                  text={`${distM.toFixed(2)} m`}
                  fontSize={10}
                  fontStyle="bold"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  fill="#ECEAE4"
                />
              </Group>
            );
          })}

          {/* Draw Module / Draw Custom Zone Rubberband */}
          {(interaction?.mode === 'draw_module' || interaction?.mode === 'draw_zone') &&
            (() => {
              const minX = Math.min(interaction.startWx, interaction.curWx);
              const maxX = Math.max(interaction.startWx, interaction.curWx);
              const minZ = Math.min(interaction.startWz, interaction.curWz);
              const maxZ = Math.max(interaction.startWz, interaction.curWz);
              const [rx, rz] = worldToScreen(minX, minZ);
              const rw = (maxX - minX) * px;
              const rh = (maxZ - minZ) * px;
              const col =
                interaction.mode === 'draw_module'
                  ? '#C8B88A'
                  : customZoneDraft.color || '#6BB89C';
              return (
                <Group>
                  <Rect
                    x={rx}
                    y={rz}
                    width={rw}
                    height={rh}
                    fill={col}
                    opacity={0.18}
                    stroke={col}
                    strokeWidth={1.75}
                    dash={[5, 3]}
                  />
                  <Text
                    x={rx}
                    y={rz - 15}
                    text={`${(maxX - minX).toFixed(2)} × ${(maxZ - minZ).toFixed(2)} m`}
                    fontSize={10}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill="#ECEAE4"
                  />
                </Group>
              );
            })()}

          {/* Palette Drag-and-Drop Ghost */}
          {dropPreview &&
            (() => {
              const [dx, dz] = worldToScreen(dropPreview.x, dropPreview.z);
              const wPx = dropPreview.dims[0] * px;
              const dPx = dropPreview.dims[2] * px;
              const col = dropPreview.result.valid ? '#48A878' : '#D0675A';
              return (
                <Group x={dx} y={dz}>
                  <Rect
                    x={-wPx / 2}
                    y={-dPx / 2}
                    width={wPx}
                    height={dPx}
                    fill={col}
                    opacity={0.26}
                    stroke={col}
                    strokeWidth={2}
                    dash={[5, 3]}
                  />
                  <Text
                    x={-wPx / 2}
                    y={-6}
                    width={wPx}
                    align="center"
                    text={ZONE_META[dropPreview.type].shortLabel}
                    fontSize={10}
                    fontStyle="bold"
                    fill="#ECEAE4"
                  />
                </Group>
              );
            })()}

          {/* Marquee Box Select */}
          {interaction?.mode === 'marquee' &&
            Math.hypot(interaction.curWx - interaction.startWx, interaction.curWz - interaction.startWz) >
              0.12 &&
            (() => {
              const minX = Math.min(interaction.startWx, interaction.curWx);
              const minZ = Math.min(interaction.startWz, interaction.curWz);
              const [mx, mz] = worldToScreen(minX, minZ);
              return (
                <Rect
                  x={mx}
                  y={mz}
                  width={Math.abs(interaction.curWx - interaction.startWx) * px}
                  height={Math.abs(interaction.curWz - interaction.startWz) * px}
                  fill="#C8B88A"
                  opacity={0.12}
                  stroke="#C8B88A"
                  strokeWidth={1.25}
                  dash={[4, 3]}
                />
              );
            })()}
        </Layer>
      </Stage>

      {/* CAD Secondary Tool Strip & Measurement Clear (Hidden in Compact PiP) */}
      {!compact && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute bottom-9 left-2 z-20 flex flex-wrap items-center gap-1 bg-[var(--panel)]/95 border border-[var(--line)] rounded-[3px] p-1 text-[11px]"
        >
          <button
            type="button"
            onClick={() => setEditorTool(editorTool === 'draw_module' ? 'select' : 'draw_module')}
            title="Click and drag on the 2D CAD grid to draw a new pressurized module"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border transition-colors ${
              editorTool === 'draw_module'
                ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Box className="w-3 h-3" />
            <span>Draw Module</span>
          </button>

          <button
            type="button"
            onClick={() => setEditorTool(editorTool === 'draw_zone' ? 'select' : 'draw_zone')}
            title={`Click and drag inside a module to draw "${customZoneDraft.name}"`}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border transition-colors ${
              editorTool === 'draw_zone'
                ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <PencilRuler className="w-3 h-3" />
            <span>Draw Zone</span>
          </button>

          <button
            type="button"
            onClick={() => setEditorTool(editorTool === 'connect' ? 'select' : 'connect')}
            title="Click Module A then Module B to connect them with an internal hatch"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border transition-colors ${
              editorTool === 'connect'
                ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Link2 className="w-3 h-3" />
            <span>{connectSourceModId ? 'Click 2nd Module...' : 'Connect'}</span>
          </button>

          <button
            type="button"
            onClick={() => setEditorTool(editorTool === 'measure' ? 'select' : 'measure')}
            title="Click and drag between two points to measure exact CAD distance in meters"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border transition-colors ${
              editorTool === 'measure'
                ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Ruler className="w-3 h-3" />
            <span>Measure</span>
          </button>

          {measurements.length > 0 && (
            <button
              type="button"
              onClick={() => setMeasurements([])}
              className="px-2 py-1 rounded-[3px] text-[var(--muted)] hover:text-[var(--danger)]"
            >
              Clear ({measurements.length})
            </button>
          )}

          <button
            type="button"
            onClick={fitToScreen}
            title="Fit station to 2D canvas (F)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Fit</span>
          </button>
        </div>
      )}

      {/* Live Validity Readout */}
      {!compact &&
        (liveValidity || dropPreview) &&
        (() => {
          const active = dropPreview
            ? {
                result: dropPreview.result,
                dims: dropPreview.dims,
                pos: [dropPreview.x, 0, dropPreview.z] as Vec3,
              }
            : liveValidity
            ? {
                result: liveValidity.result,
                dims: liveValidity.dims,
                pos: liveValidity.pos,
              }
            : null;
          if (!active) return null;
          const [sx, sy] = worldToScreen(active.pos[0], active.pos[2]);
          const vol = active.dims[0] * active.dims[1] * active.dims[2];
          return (
            <div
              style={{
                left: `${Math.min(viewSize.width - 230, Math.max(8, sx - 90))}px`,
                top: `${Math.max(44, sy - (active.dims[2] * px) / 2 - 44)}px`,
              }}
              className={`pointer-events-none absolute z-30 px-2.5 py-1.5 rounded-[3px] border text-[11px] bg-[var(--panel)] ${
                active.result.valid
                  ? 'border-[#48A878] text-[#ECEAE4]'
                  : 'border-[#D0675A] text-[#ECEAE4]'
              }`}
            >
              <div className="flex items-center gap-2 font-mono tabular-nums">
                <span className={active.result.valid ? 'text-[#48A878]' : 'text-[#D0675A]'}>
                  {active.result.valid ? 'VALID' : 'INVALID'}
                </span>
                <span className="text-[var(--muted)]">
                  {active.dims[0].toFixed(1)}×{active.dims[1].toFixed(1)}×{active.dims[2].toFixed(1)}m ·{' '}
                  {vol.toFixed(1)} m³
                </span>
              </div>
              <div className="text-[11px] text-[var(--muted)]">{active.result.reason}</div>
            </div>
          );
        })()}

      {/* Swap Banner */}
      {!compact && swapPrompt && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute top-12 left-1/2 -translate-x-1/2 z-30 bg-[var(--panel)] border border-[var(--accent)] rounded-[3px] px-3 py-2 flex items-center gap-3 text-[12px]"
        >
          <span className="text-[var(--text)]">
            Swap <strong>{swapPrompt.movedName}</strong> and{' '}
            <strong>{swapPrompt.targetName}</strong>?
          </span>
          <button
            type="button"
            onClick={() => {
              moveZonesBatch(
                [
                  {
                    id: swapPrompt.movedId,
                    position: swapPrompt.prevPos,
                    moduleId: swapPrompt.prevModuleId,
                  },
                ],
                false
              );
              swapZones(swapPrompt.movedId, swapPrompt.targetId);
              setSwapPrompt(null);
            }}
            className="px-2.5 py-1 rounded-[3px] bg-[var(--accent)] text-[var(--bg)] font-semibold hover:opacity-90"
          >
            Swap
          </button>
          <button
            type="button"
            onClick={() => setSwapPrompt(null)}
            className="px-2 py-1 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]"
          >
            Keep Overlap
          </button>
        </div>
      )}

      {!compact && dropToast && (
        <div className="pointer-events-none absolute top-12 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-[3px] bg-[var(--panel)] border border-[var(--danger)] text-[12px] text-[var(--danger)]">
          {dropToast}
        </div>
      )}

      {/* Right-Click Context Menu */}
      {!compact && contextMenu && contextZone && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="absolute z-40 w-44 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] py-1 text-[12px]"
        >
          <div className="px-3 py-1 text-[11px] text-[var(--muted)] border-b border-[var(--line)] truncate">
            {contextZone.customLabel || contextZone.name}
          </div>
          <button
            type="button"
            onClick={() => {
              duplicateZones([contextZone.id]);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
          >
            <span className="flex items-center gap-2">
              <Copy className="w-3.5 h-3.5 text-[var(--muted)]" />
              Duplicate
            </span>
            <span className="text-[11px] font-mono text-[var(--muted)]">Ctrl+D</span>
          </button>
          <button
            type="button"
            onClick={() => {
              rotateSelectedZones([contextZone.id]);
              setContextMenu(null);
            }}
            disabled={Boolean(contextZone.locked)}
            className="w-full px-3 py-1.5 text-left text-[var(--text)] hover:bg-[var(--bg)] disabled:opacity-40 flex items-center justify-between"
          >
            <span className="flex items-center gap-2">
              <RotateCw className="w-3.5 h-3.5 text-[var(--muted)]" />
              Rotate 90°
            </span>
            <span className="text-[11px] font-mono text-[var(--muted)]">R</span>
          </button>
          <button
            type="button"
            onClick={() => {
              toggleZonesLock([contextZone.id]);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-between"
          >
            <span className="flex items-center gap-2">
              {contextZone.locked ? (
                <Unlock className="w-3.5 h-3.5 text-[var(--accent)]" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-[var(--muted)]" />
              )}
              {contextZone.locked ? 'Unlock' : 'Lock'}
            </span>
          </button>
          <div className="my-1 border-t border-[var(--line)]" />
          <button
            type="button"
            onClick={() => {
              deleteZones([contextZone.id]);
              setContextMenu(null);
            }}
            disabled={Boolean(contextZone.locked)}
            className="w-full px-3 py-1.5 text-left text-[var(--danger)] hover:bg-[var(--bg)] disabled:opacity-40 flex items-center justify-between"
          >
            <span className="flex items-center gap-2">
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </span>
            <span className="text-[11px] font-mono text-[var(--muted)]">Del</span>
          </button>
        </div>
      )}

      {/* Bottom CAD Telemetry, Scale Bar & Coordinates Strip */}
      {!compact && (
        <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
          <div className="px-2.5 py-1 rounded-[3px] bg-[var(--panel)]/95 border border-[var(--line)] flex items-center gap-3 font-mono tabular-nums">
            <span className="text-[var(--text)]">CAD X–Z</span>
            {cursorWorld && (
              <span>
                X {cursorWorld.x >= 0 ? '+' : ''}
                {cursorWorld.x.toFixed(2)}m · Z {cursorWorld.z >= 0 ? '+' : ''}
                {cursorWorld.z.toFixed(2)}m
              </span>
            )}
            {singleSelectedModule && (
              <span className="text-[var(--accent)]">
                {singleSelectedModule.name} ({singleSelectedModule.length.toFixed(1)}m)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* CAD Scale Bracket */}
            <div className="px-2 py-1 rounded-[3px] bg-[var(--panel)]/95 border border-[var(--line)] flex items-center gap-2 font-mono tabular-nums">
              <span
                style={{ width: `${Math.max(24, Math.min(120, scaleBarPx))}px` }}
                className="h-1.5 border-b border-l border-r border-[var(--accent)] inline-block"
              />
              <span className="text-[var(--text)]">{scaleBarMeters} m</span>
            </div>

            <div className="px-2.5 py-1 rounded-[3px] bg-[var(--panel)]/95 border border-[var(--line)] font-mono tabular-nums text-[var(--text)]">
              {Math.round((cam.pxPerMeter / 38) * 100)}%
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
