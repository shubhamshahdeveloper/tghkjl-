import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileImage,
  Link2,
  PencilRuler,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  convertBlueprintToHabitatLayout,
  type DetectedConnection,
  type DetectedRoom,
  detectRoomsFromRgbaBuffer,
  inferRoomConnections,
  rasterizeBlueprintFile,
  recalibrateRoomsMeters,
} from '../../engine/blueprintDetector';
import { ALL_ZONE_TYPES, ZONE_META } from '../../engine/rulesEngine';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';
import type { ZoneType } from '../../types/habitat';

interface BlueprintImportModalProps {
  open: boolean;
  onClose: () => void;
}

type ModalMode = 'upload' | 'draw';

type CanvasDrag =
  | { kind: 'draw'; startNx: number; startNy: number; curNx: number; curNy: number }
  | { kind: 'move'; roomId: string; offsetNx: number; offsetNy: number }
  | { kind: 'resize'; roomId: string; corner: 'se' };

export const BlueprintImportModal: React.FC<BlueprintImportModalProps> = ({ open, onClose }) => {
  const mission = useHabiForgeStore((s) => s.mission);
  const applyImportedBlueprintLayout = useHabiForgeStore((s) => s.applyImportedBlueprintLayout);

  const [mode, setMode] = useState<ModalMode>('upload');
  const [planName, setPlanName] = useState('Custom Floor Plan Habitat');
  const [spanMeters, setSpanMeters] = useState(18);
  const [aspectRatio, setAspectRatio] = useState(0.625);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rooms, setRooms] = useState<DetectedRoom[]>([]);
  const [connections, setConnections] = useState<DetectedConnection[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dragState, setDragState] = useState<CanvasDrag | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasBoxRef = useRef<HTMLDivElement>(null);
  const rawImageRef = useRef<{ data: Uint8ClampedArray; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setConnectFromId(null);
  }, [open]);

  const loadSampleStarterRooms = useCallback(() => {
    const starter: DetectedRoom[] = [
      {
        id: 'bp-room-1',
        name: 'Command & Lab',
        nx: 0.14,
        ny: 0.34,
        nw: 0.24,
        nh: 0.32,
        xM: 0,
        zM: 0,
        lengthM: 4.3,
        widthM: 3.6,
        areaSqM: 15.5,
        assignedType: 'work',
        customColor: ZONE_META.work.color,
        shape: 'cylinder',
        included: true,
      },
      {
        id: 'bp-room-2',
        name: 'Central Hub & Galley',
        nx: 0.39,
        ny: 0.3,
        nw: 0.22,
        nh: 0.4,
        xM: 0,
        zM: 0,
        lengthM: 4.0,
        widthM: 4.2,
        areaSqM: 16.8,
        assignedType: 'food',
        customColor: ZONE_META.food.color,
        shape: 'node',
        included: true,
      },
      {
        id: 'bp-room-3',
        name: 'Crew Sleep Wing',
        nx: 0.62,
        ny: 0.34,
        nw: 0.24,
        nh: 0.32,
        xM: 0,
        zM: 0,
        lengthM: 4.3,
        widthM: 3.6,
        areaSqM: 15.5,
        assignedType: 'sleep',
        customColor: ZONE_META.sleep.color,
        shape: 'cylinder',
        included: true,
      },
    ];
    const calibrated = recalibrateRoomsMeters(starter, 0.625, spanMeters);
    setAspectRatio(0.625);
    setPreviewUrl(null);
    rawImageRef.current = null;
    setRooms(calibrated);
    setConnections(inferRoomConnections(calibrated));
    setSelectedRoomId(calibrated[0].id);
    setMode('draw');
    setErrorMsg(null);
  }, [spanMeters]);

  const handleFilePicked = async (file: File) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const cleanBase = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (cleanBase) setPlanName(cleanBase);

      const { previewDataUrl, imageData, width, height } = await rasterizeBlueprintFile(file);
      rawImageRef.current = { data: imageData.data, width, height };
      const ratio = height / width;
      setAspectRatio(ratio);
      setPreviewUrl(previewDataUrl);

      const analysis = detectRoomsFromRgbaBuffer(imageData.data, width, height, spanMeters);
      setRooms(analysis.rooms);
      setConnections(analysis.connections);
      setSelectedRoomId(analysis.rooms[0]?.id || null);
      if (analysis.rooms.length === 0) {
        setErrorMsg(
          'No clear enclosed walls were found automatically. Drag on the canvas to trace rooms manually.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process blueprint file.');
    } finally {
      setLoading(false);
    }
  };

  const handleSpanChange = (nextSpan: number) => {
    const clamped = Math.max(6, Math.min(48, nextSpan));
    setSpanMeters(clamped);
    setRooms((prev) => recalibrateRoomsMeters(prev, aspectRatio, clamped));
  };

  const toNormCoords = (clientX: number, clientY: number) => {
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 10 || rect.height < 10) return { nx: 0.5, ny: 0.5 };
    return {
      nx: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      ny: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const { nx, ny } = toNormCoords(e.clientX, e.clientY);

    // Check resize handle of currently selected room first
    if (selectedRoomId) {
      const sel = rooms.find((r) => r.id === selectedRoomId);
      if (sel) {
        const hx = sel.nx + sel.nw;
        const hy = sel.ny + sel.nh;
        if (Math.hypot(nx - hx, ny - hy) < 0.032) {
          setDragState({ kind: 'resize', roomId: sel.id, corner: 'se' });
          return;
        }
      }
    }

    // Hit-test existing rooms (reverse draw order)
    const hitRoom = [...rooms]
      .reverse()
      .find((r) => nx >= r.nx && nx <= r.nx + r.nw && ny >= r.ny && ny <= r.ny + r.nh);

    if (hitRoom) {
      if (connectFromId) {
        if (connectFromId !== hitRoom.id) {
          const exists = connections.some(
            (c) =>
              (c.roomAId === connectFromId && c.roomBId === hitRoom.id) ||
              (c.roomAId === hitRoom.id && c.roomBId === connectFromId)
          );
          if (!exists) {
            setConnections((prev) => [
              ...prev,
              {
                id: `bp-conn-${Date.now().toString(36)}`,
                roomAId: connectFromId,
                roomBId: hitRoom.id,
              },
            ]);
          }
        }
        setConnectFromId(null);
        setSelectedRoomId(hitRoom.id);
        return;
      }

      setSelectedRoomId(hitRoom.id);
      setDragState({
        kind: 'move',
        roomId: hitRoom.id,
        offsetNx: nx - hitRoom.nx,
        offsetNy: ny - hitRoom.ny,
      });
      return;
    }

    // Start drawing a new room rectangle cleanly
    setDragState({ kind: 'draw', startNx: nx, startNy: ny, curNx: nx, curNy: ny });
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    const { nx, ny } = toNormCoords(e.clientX, e.clientY);

    if (dragState.kind === 'draw') {
      setDragState({ ...dragState, curNx: nx, curNy: ny });
      return;
    }

    if (dragState.kind === 'move') {
      setRooms((prev) => {
        const updated = prev.map((r) => {
          if (r.id !== dragState.roomId) return r;
          const nextNx = Math.max(0, Math.min(1 - r.nw, nx - dragState.offsetNx));
          const nextNy = Math.max(0, Math.min(1 - r.nh, ny - dragState.offsetNy));
          return { ...r, nx: nextNx, ny: nextNy };
        });
        return recalibrateRoomsMeters(updated, aspectRatio, spanMeters);
      });
      return;
    }

    if (dragState.kind === 'resize') {
      setRooms((prev) => {
        const updated = prev.map((r) => {
          if (r.id !== dragState.roomId) return r;
          const nextNw = Math.max(0.06, Math.min(1 - r.nx, nx - r.nx));
          const nextNh = Math.max(0.06, Math.min(1 - r.ny, ny - r.ny));
          return { ...r, nw: nextNw, nh: nextNh };
        });
        return recalibrateRoomsMeters(updated, aspectRatio, spanMeters);
      });
    }
  };

  const handleCanvasPointerUp = () => {
    if (!dragState) return;
    if (dragState.kind === 'draw') {
      const minX = Math.min(dragState.startNx, dragState.curNx);
      const minY = Math.min(dragState.startNy, dragState.curNy);
      const nw = Math.abs(dragState.curNx - dragState.startNx);
      const nh = Math.abs(dragState.curNy - dragState.startNy);
      if (nw >= 0.05 && nh >= 0.05) {
        const nextIdx = rooms.length;
        const role = ALL_ZONE_TYPES[nextIdx % ALL_ZONE_TYPES.length];
        const newRoom: DetectedRoom = {
          id: `bp-room-${Date.now().toString(36)}-${nextIdx}`,
          name: `Custom Zone ${nextIdx + 1}`,
          nx: minX,
          ny: minY,
          nw,
          nh,
          xM: 0,
          zM: 0,
          lengthM: 4,
          widthM: 3,
          areaSqM: 12,
          assignedType: role,
          customColor: ZONE_META[role].color,
          shape: Math.abs(nw - nh) < 0.05 ? 'node' : 'cylinder',
          included: true,
        };
        const nextRooms = recalibrateRoomsMeters([...rooms, newRoom], aspectRatio, spanMeters);
        setRooms(nextRooms);
        setConnections(inferRoomConnections(nextRooms));
        setSelectedRoomId(newRoom.id);
        setErrorMsg(null);
      }
    } else {
      setConnections(inferRoomConnections(rooms));
    }
    setDragState(null);
  };

  const activeCount = useMemo(() => rooms.filter((r) => r.included).length, [rooms]);

  const handleConvert = () => {
    const layout = convertBlueprintToHabitatLayout(rooms, connections, mission, planName);
    applyImportedBlueprintLayout(
      layout,
      `Converted "${planName}" (${activeCount} rooms) into editable 2D & 3D habitat.`
    );
    onClose();
  };

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[90vh] bg-[var(--panel)] border border-[var(--line)] rounded-[3px] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-[var(--line)] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text)]">
              Import Blueprint or Draw Floor Plan
            </h2>
            <p className="text-[11px] text-[var(--muted)]">
              Upload PNG, JPG or PDF to detect rooms &amp; connections, or draw rooms directly, then convert to 2D &amp; 3D.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode & Controls Strip */}
        <div className="px-4 py-2 bg-[var(--bg)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-3 text-[12px] shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMode('upload')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border transition-colors ${
                mode === 'upload'
                  ? 'bg-[var(--panel)] border-[var(--accent)] text-[var(--accent)] font-medium'
                  : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload PNG / JPG / PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('draw');
                if (rooms.length === 0) loadSampleStarterRooms();
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border transition-colors ${
                mode === 'draw'
                  ? 'bg-[var(--panel)] border-[var(--accent)] text-[var(--accent)] font-medium'
                  : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <PencilRuler className="w-3.5 h-3.5" />
              <span>Draw Floor Plan</span>
            </button>
            <button
              type="button"
              onClick={loadSampleStarterRooms}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[3px] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]"
            >
              <Plus className="w-3 h-3" />
              <span>Starter Rooms</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
              <span>Station Name</span>
              <input
                type="text"
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                className="w-40 px-2 py-1 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
              <span>Total Span</span>
              <input
                type="number"
                min={6}
                max={48}
                step={1}
                value={spanMeters}
                onChange={(e) => handleSpanChange(parseFloat(e.target.value || '18'))}
                className="w-16 px-2 py-1 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
              <span>m</span>
            </label>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) handleFilePicked(f);
          }}
          className="hidden"
        />

        {/* Body: Left Interactive Blueprint Canvas + Right Detected Room Assignment List */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-[var(--line)] overflow-hidden">
          {/* Interactive Canvas */}
          <div className="flex-1 p-3 flex flex-col gap-2 min-w-0 min-h-0 bg-[var(--bg)]">
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
              <span>
                Drag to draw a new room · Click a room to move or resize bottom-right handle
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {mode === 'upload' && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[var(--panel)] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--text)]"
                  >
                    <FileImage className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>{previewUrl ? 'Replace File' : 'Choose File'}</span>
                  </button>
                )}
                {rooms.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setRooms([]);
                      setConnections([]);
                      setSelectedRoomId(null);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] bg-[var(--panel)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>

            {errorMsg && (
              <div className="px-3 py-1.5 rounded-[3px] bg-[var(--panel)] border border-[var(--warning)] text-[11px] text-[var(--warning)]">
                {errorMsg}
              </div>
            )}

            <div className="flex-1 min-h-[260px] flex items-center justify-center overflow-hidden">
              {mode === 'upload' && !previewUrl && rooms.length === 0 ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-full min-h-[260px] border border-dashed border-[var(--line)] hover:border-[var(--accent)] rounded-[3px] flex flex-col items-center justify-center gap-2 text-center p-6 bg-[var(--panel)]/40 transition-colors"
                >
                  <Upload className="w-7 h-7 text-[var(--accent)]" />
                  <div className="text-[13px] font-medium text-[var(--text)]">
                    Click to select a PNG, JPG, or PDF floor plan blueprint
                  </div>
                  <div className="text-[11px] text-[var(--muted)] max-w-md">
                    HabiForge automatically detects walls, enclosed rooms, dimensions, and doorway connections — or switch to Draw Floor Plan to sketch rooms yourself.
                  </div>
                </button>
              ) : (
                <div
                  ref={canvasBoxRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerLeave={handleCanvasPointerUp}
                  style={{
                    aspectRatio: `${1 / Math.max(0.4, Math.min(1.4, aspectRatio))}`,
                  }}
                  className="relative w-full max-h-full border border-[var(--line)] rounded-[3px] bg-[#121315] select-none overflow-hidden cursor-crosshair"
                >
                  {/* CAD Engineering Grid Background */}
                  <div
                    className="absolute inset-0 pointer-events-none opacity-35"
                    style={{
                      backgroundImage:
                        'linear-gradient(to right, #2A2C30 1px, transparent 1px), linear-gradient(to bottom, #2A2C30 1px, transparent 1px)',
                      backgroundSize: '24px 24px',
                    }}
                  />

                  {/* Subtle Blueprint Reference Underlay ONLY inside Detection Modal */}
                  {previewUrl && (
                    <img
                      src={previewUrl}
                      alt="Uploaded blueprint reference"
                      className="absolute inset-0 w-full h-full object-fill opacity-35 pointer-events-none"
                    />
                  )}

                  {/* Connection Links SVG */}
                  <svg className="absolute inset-0 w-full h-full pointer-events-none">
                    {connections.map((conn) => {
                      const a = rooms.find((r) => r.id === conn.roomAId && r.included);
                      const b = rooms.find((r) => r.id === conn.roomBId && r.included);
                      if (!a || !b) return null;
                      return (
                        <line
                          key={conn.id}
                          x1={`${(a.nx + a.nw * 0.5) * 100}%`}
                          y1={`${(a.ny + a.nh * 0.5) * 100}%`}
                          x2={`${(b.nx + b.nw * 0.5) * 100}%`}
                          y2={`${(b.ny + b.nh * 0.5) * 100}%`}
                          stroke="#8A9A6B"
                          strokeWidth={2}
                          strokeDasharray="4 3"
                        />
                      );
                    })}
                  </svg>

                  {/* Detected / Drawn Room Boxes */}
                  {rooms.map((room) => {
                    const isSel = selectedRoomId === room.id;
                    const color = room.customColor || ZONE_META[room.assignedType].color;
                    return (
                      <div
                        key={room.id}
                        style={{
                          left: `${room.nx * 100}%`,
                          top: `${room.ny * 100}%`,
                          width: `${room.nw * 100}%`,
                          height: `${room.nh * 100}%`,
                          borderColor: isSel ? '#ECEAE4' : color,
                          backgroundColor: room.included ? `${color}33` : 'transparent',
                          opacity: room.included ? 1 : 0.38,
                        }}
                        className="absolute border-2 rounded-[2px] flex flex-col items-center justify-center p-1 text-center cursor-move"
                      >
                        <div className="text-[11px] font-semibold text-[#ECEAE4] leading-tight truncate max-w-full drop-shadow">
                          {room.name}
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-[#C8B88A] drop-shadow">
                          {room.lengthM.toFixed(1)}×{room.widthM.toFixed(1)} m
                        </div>
                        {isSel && (
                          <div
                            title="Drag corner to resize"
                            className="absolute -right-1.5 -bottom-1.5 w-3 h-3 bg-[#C8B88A] border border-[#121315] rounded-[2px] cursor-nwse-resize"
                          />
                        )}
                      </div>
                    );
                  })}

                  {/* Active Draw Rubberband */}
                  {dragState?.kind === 'draw' && (
                    <div
                      style={{
                        left: `${Math.min(dragState.startNx, dragState.curNx) * 100}%`,
                        top: `${Math.min(dragState.startNy, dragState.curNy) * 100}%`,
                        width: `${Math.abs(dragState.curNx - dragState.startNx) * 100}%`,
                        height: `${Math.abs(dragState.curNy - dragState.startNy) * 100}%`,
                      }}
                      className="absolute border-2 border-dashed border-[#C8B88A] bg-[#C8B88A]/15 pointer-events-none"
                    />
                  )}

                  {loading && (
                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-[12px] text-[var(--accent)]">
                      Detecting walls, rooms &amp; connections...
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right List: Review, Rename, Assign Function & Link */}
          <div className="w-full md:w-[320px] flex flex-col min-h-0 bg-[var(--panel)] shrink-0">
            <div className="px-3 py-2 border-b border-[var(--line)] flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[var(--text)]">
                Rooms &amp; Zones ({activeCount})
              </span>
              <div className="flex items-center gap-1.5">
                {selectedRoomId && (
                  <button
                    type="button"
                    onClick={() =>
                      setConnectFromId(connectFromId ? null : selectedRoomId)
                    }
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] border text-[11px] ${
                      connectFromId
                        ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                        : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Link2 className="w-3 h-3" />
                    <span>{connectFromId ? 'Pick Target...' : 'Link Room'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--line)]">
              {rooms.length === 0 ? (
                <div className="p-4 text-[12px] text-[var(--muted)] leading-relaxed">
                  Upload a blueprint file or drag rectangles on the canvas to define rooms. Each room becomes a real pressurized module &amp; functional zone in 2D and 3D.
                </div>
              ) : (
                rooms.map((room) => {
                  const isSel = selectedRoomId === room.id;
                  return (
                    <div
                      key={room.id}
                      onClick={() => setSelectedRoomId(room.id)}
                      className={`p-2.5 space-y-2 cursor-pointer transition-colors ${
                        isSel ? 'bg-[var(--bg)]' : 'hover:bg-[var(--bg)]/50'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={room.included}
                          onChange={(e) =>
                            setRooms((prev) =>
                              prev.map((r) =>
                                r.id === room.id ? { ...r, included: e.target.checked } : r
                              )
                            )
                          }
                          className="accent-[var(--accent)]"
                        />
                        <input
                          type="text"
                          value={room.name}
                          onChange={(e) =>
                            setRooms((prev) =>
                              prev.map((r) =>
                                r.id === room.id ? { ...r, name: e.target.value } : r
                              )
                            )
                          }
                          placeholder="Zone / Room name"
                          className="flex-1 min-w-0 px-2 py-1 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRooms((prev) => prev.filter((r) => r.id !== room.id));
                            setConnections((prev) =>
                              prev.filter(
                                (c) => c.roomAId !== room.id && c.roomBId !== room.id
                              )
                            );
                          }}
                          className="p-1 text-[var(--muted)] hover:text-[var(--danger)]"
                          title="Remove room"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <select
                          value={room.assignedType}
                          onChange={(e) => {
                            const nextType = e.target.value as ZoneType;
                            setRooms((prev) =>
                              prev.map((r) =>
                                r.id === room.id
                                  ? {
                                      ...r,
                                      assignedType: nextType,
                                      customColor: ZONE_META[nextType].color,
                                    }
                                  : r
                              )
                            );
                          }}
                          className="flex-1 px-2 py-1 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                        >
                          {ALL_ZONE_TYPES.map((zt) => (
                            <option key={zt} value={zt}>
                              Function: {ZONE_META[zt].shortLabel}
                            </option>
                          ))}
                        </select>
                        <span className="font-mono tabular-nums text-[var(--muted)] shrink-0">
                          {room.lengthM.toFixed(1)}×{room.widthM.toFixed(1)} m
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-[var(--line)] space-y-2 shrink-0">
              <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>Detected connections</span>
                <span className="font-mono tabular-nums text-[var(--text)]">
                  {connections.length} hatches
                </span>
              </div>
              <button
                type="button"
                disabled={activeCount === 0}
                onClick={handleConvert}
                className="w-full py-2 px-3 rounded-[3px] bg-[var(--accent)] text-[var(--bg)] text-[12px] font-semibold hover:opacity-90 disabled:opacity-40 transition-opacity"
              >
                Convert to 2D &amp; 3D Habitat
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
