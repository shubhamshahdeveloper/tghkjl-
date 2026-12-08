import express from 'express';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import {
  deleteMongoLayout,
  getMongoDb,
  getMongoLayoutById,
  isMongoConfigured,
  listMongoLayouts,
  saveMongoLayout,
} from './src/db/mongoStore';
import { DEFAULT_SAMPLE_MISSION, generateThreeLayouts } from './src/engine/generator';
import { optimizeHabitatLayout } from './src/engine/optimizer';
import { validateHabitatLayout } from './src/engine/rulesEngine';
import type { HabitatLayout, MissionConfig, SavedLayoutRecord } from './src/types/habitat';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const LOCAL_STORE_PATH = path.resolve(DATA_DIR, 'layouts.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function createDefaultSeedRecords(): SavedLayoutRecord[] {
  const seededLayouts = generateThreeLayouts(DEFAULT_SAMPLE_MISSION);
  return seededLayouts.map((layout) => ({
    id: layout.id,
    name: layout.name,
    layout,
    validation: validateHabitatLayout(layout),
    savedAt: layout.createdAt,
    storageSource: 'server_local',
  }));
}

function readLocalLayouts(): SavedLayoutRecord[] {
  ensureDataDir();
  if (!fs.existsSync(LOCAL_STORE_PATH)) {
    const records = createDefaultSeedRecords();
    fs.writeFileSync(LOCAL_STORE_PATH, JSON.stringify(records, null, 2), 'utf-8');
    return records;
  }
  try {
    const raw = fs.readFileSync(LOCAL_STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalLayouts(records: SavedLayoutRecord[]) {
  ensureDataDir();
  fs.writeFileSync(LOCAL_STORE_PATH, JSON.stringify(records, null, 2), 'utf-8');
}

function validateMissionInput(input: Partial<MissionConfig>): { valid: boolean; error?: string; mission?: MissionConfig } {
  const name = typeof input.name === 'string' && input.name.trim().length > 0 ? input.name.trim().slice(0, 120) : '';
  if (!name) return { valid: false, error: 'Mission name is required.' };

  const crewSize = Number(input.crewSize);
  if (!Number.isInteger(crewSize) || crewSize < 1 || crewSize > 16) {
    return { valid: false, error: 'Crew size must be an integer between 1 and 16.' };
  }

  const missionDays = Number(input.missionDays);
  if (!Number.isFinite(missionDays) || missionDays < 1 || missionDays > 1500) {
    return { valid: false, error: 'Mission days must be between 1 and 1500.' };
  }

  const moduleLength = Number(input.moduleLength ?? 8.2);
  const moduleRadius = Number(input.moduleRadius ?? 2.25);
  const moduleCount = Number(input.moduleCount ?? 3);

  if (moduleLength < 4 || moduleLength > 16) {
    return { valid: false, error: 'Module length must be between 4 m and 16 m.' };
  }
  if (moduleRadius < 1.5 || moduleRadius > 4.5) {
    return { valid: false, error: 'Module radius must be between 1.5 m and 4.5 m.' };
  }
  if (!Number.isInteger(moduleCount) || moduleCount < 1 || moduleCount > 6) {
    return { valid: false, error: 'Module count must be between 1 and 6.' };
  }

  const habitatShape = input.habitatShape === 'single_cylinder' ? 'single_cylinder' : 'modular_station';
  const allowedZones = new Set(['sleep', 'hygiene', 'food', 'exercise', 'work', 'medical', 'storage']);
  const requiredZones = Array.isArray(input.requiredZones)
    ? input.requiredZones.filter((z): z is MissionConfig['requiredZones'][number] => allowedZones.has(String(z)))
    : DEFAULT_SAMPLE_MISSION.requiredZones;

  return {
    valid: true,
    mission: {
      id: typeof input.id === 'string' && input.id ? input.id : `mission-${Date.now().toString(36)}`,
      name,
      crewSize,
      missionDays,
      habitatShape,
      moduleLength,
      moduleRadius,
      moduleCount,
      requiredZones: requiredZones.length > 0 ? requiredZones : DEFAULT_SAMPLE_MISSION.requiredZones,
      notes: typeof input.notes === 'string' ? input.notes.slice(0, 600) : '',
    },
  };
}

function isValidLayoutPayload(body: unknown): body is HabitatLayout {
  if (!body || typeof body !== 'object') return false;
  const obj = body as Partial<HabitatLayout>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.name === 'string' &&
    Array.isArray(obj.modules) &&
    Array.isArray(obj.zones) &&
    Array.isArray(obj.hatches) &&
    Boolean(obj.mission)
  );
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Health check
  app.get('/api/health', async (_req, res) => {
    const mongoConfigured = isMongoConfigured();
    const db = mongoConfigured ? await getMongoDb() : null;
    res.json({
      ok: true,
      service: 'habiforge-api',
      mongoConfigured,
      mongoConnected: Boolean(db),
      storageMode: db ? 'mongodb' : 'server_local',
    });
  });

  // POST /api/habitats/generate -> 3 deterministic scored layouts
  app.post('/api/habitats/generate', (req, res) => {
    const check = validateMissionInput(req.body || {});
    if (!check.valid || !check.mission) {
      res.status(400).json({ error: check.error || 'Invalid mission parameters.' });
      return;
    }
    const variants = generateThreeLayouts(check.mission).map((layout) => ({
      layout,
      validation: validateHabitatLayout(layout),
    }));
    res.json({
      mission: check.mission,
      variants,
    });
  });

  // POST /api/layouts/validate -> scores, issues, volume stats, BFS exit paths
  app.post('/api/layouts/validate', (req, res) => {
    const payload = req.body?.layout ?? req.body;
    if (!isValidLayoutPayload(payload)) {
      res.status(400).json({ error: 'Invalid layout payload.' });
      return;
    }
    const validation = validateHabitatLayout(payload);
    res.json({ validation });
  });

  // POST /api/layouts/optimize -> top 3 validated candidates with score gains
  app.post('/api/layouts/optimize', (req, res) => {
    const payload = req.body?.layout ?? req.body;
    if (!isValidLayoutPayload(payload)) {
      res.status(400).json({ error: 'Invalid layout payload.' });
      return;
    }
    const candidates = optimizeHabitatLayout(payload);
    res.json({ candidates });
  });

  // GET /api/layouts -> list saved layouts (MongoDB if configured, else local JSON store)
  app.get('/api/layouts', async (_req, res) => {
    const mongoLayouts = await listMongoLayouts(createDefaultSeedRecords);
    if (mongoLayouts) {
      res.json({ layouts: mongoLayouts, source: 'mongodb' });
      return;
    }
    const layouts = readLocalLayouts();
    res.json({ layouts, source: 'server_local' });
  });

  // POST /api/layouts -> save a layout version
  app.post('/api/layouts', async (req, res) => {
    const layoutInput = req.body?.layout ?? req.body;
    if (!isValidLayoutPayload(layoutInput)) {
      res.status(400).json({ error: 'Invalid layout payload.' });
      return;
    }
    const name =
      typeof req.body?.name === 'string' && req.body.name.trim()
        ? req.body.name.trim().slice(0, 120)
        : layoutInput.name;

    const cleanId = String(layoutInput.id || `layout-${Date.now().toString(36)}`).replace(
      /[^a-zA-Z0-9_-]/g,
      ''
    );

    const cleanLayout: HabitatLayout = {
      ...layoutInput,
      id: cleanId || `layout-${Date.now().toString(36)}`,
      name,
      updatedAt: new Date().toISOString(),
    };
    const validation = validateHabitatLayout(cleanLayout);
    const record: SavedLayoutRecord = {
      id: cleanLayout.id,
      name: cleanLayout.name,
      layout: cleanLayout,
      validation,
      savedAt: new Date().toISOString(),
      storageSource: 'server_local',
    };

    const mongoSaved = await saveMongoLayout(record);
    if (mongoSaved) {
      res.status(201).json({ record: mongoSaved });
      return;
    }

    const existing = readLocalLayouts().filter((item) => item.id !== record.id);
    existing.unshift(record);
    writeLocalLayouts(existing);
    res.status(201).json({ record });
  });

  // GET /api/layouts/:id
  app.get('/api/layouts/:id', async (req, res) => {
    const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) {
      res.status(400).json({ error: 'Invalid layout ID.' });
      return;
    }

    const mongoFound = await getMongoLayoutById(id);
    if (mongoFound) {
      res.json({ record: mongoFound });
      return;
    }

    const records = readLocalLayouts();
    const found = records.find((r) => r.id === id);
    if (!found) {
      res.status(404).json({ error: 'Layout not found.' });
      return;
    }
    res.json({ record: found });
  });

  // PUT /api/layouts/:id
  app.put('/api/layouts/:id', async (req, res) => {
    const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const layoutInput = req.body?.layout ?? req.body;
    if (!id || !isValidLayoutPayload(layoutInput)) {
      res.status(400).json({ error: 'Invalid layout ID or payload.' });
      return;
    }
    const cleanLayout: HabitatLayout = {
      ...layoutInput,
      id,
      updatedAt: new Date().toISOString(),
    };
    const validation = validateHabitatLayout(cleanLayout);
    const record: SavedLayoutRecord = {
      id,
      name: cleanLayout.name,
      layout: cleanLayout,
      validation,
      savedAt: new Date().toISOString(),
      storageSource: 'server_local',
    };

    const mongoSaved = await saveMongoLayout(record);
    if (mongoSaved) {
      res.json({ record: mongoSaved });
      return;
    }

    const existing = readLocalLayouts().filter((item) => item.id !== id);
    existing.unshift(record);
    writeLocalLayouts(existing);
    res.json({ record });
  });

  // DELETE /api/layouts/:id
  app.delete('/api/layouts/:id', async (req, res) => {
    const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) {
      res.status(400).json({ error: 'Invalid layout ID.' });
      return;
    }

    const mongoDeleted = await deleteMongoLayout(id);
    if (mongoDeleted !== null) {
      res.json({ deleted: mongoDeleted });
      return;
    }

    const existing = readLocalLayouts();
    const next = existing.filter((item) => item.id !== id);
    writeLocalLayouts(next);
    res.json({ deleted: existing.length !== next.length });
  });

  // Vite dev middleware vs static production build
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HabiForge server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
