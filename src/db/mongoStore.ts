import { MongoClient, type Db } from 'mongodb';
import type { HabitatLayout, SavedLayoutRecord, ValidationResult } from '../types/habitat';

let client: MongoClient | null = null;
let dbInstance: Db | null = null;
let connectPromise: Promise<Db | null> | null = null;

export function isMongoConfigured(): boolean {
  const uri = process.env.MONGODB_URI?.trim();
  return Boolean(uri && (uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://')));
}

export async function getMongoDb(): Promise<Db | null> {
  if (!isMongoConfigured()) return null;
  if (dbInstance) return dbInstance;
  if (connectPromise) return connectPromise;

  const uri = process.env.MONGODB_URI!.trim();
  const hasDbInUri = /^mongodb(?:\+srv)?:\/\/[^/]+\/[^/?]+/.test(uri);

  connectPromise = (async () => {
    try {
      const nextClient = new MongoClient(uri, {
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 5000,
      });
      await nextClient.connect();
      const db = nextClient.db(hasDbInUri ? undefined : 'habiforge');
      await Promise.all([
        db.collection('layouts').createIndex({ id: 1 }, { unique: true }),
        db.collection('layouts').createIndex({ savedAt: -1 }),
        db.collection('missions').createIndex({ id: 1 }, { unique: true }),
        db.collection('layout_versions').createIndex({ layoutId: 1, version: -1 }),
        db.collection('analysis_results').createIndex({ layoutId: 1, analyzedAt: -1 }),
      ]);
      client = nextClient;
      dbInstance = db;
      return db;
    } catch (err) {
      console.warn(
        'MongoDB unavailable, falling back to local JSON store:',
        err instanceof Error ? err.message : 'connection error'
      );
      return null;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

export async function listMongoLayouts(
  seedDefaults: () => SavedLayoutRecord[]
): Promise<SavedLayoutRecord[] | null> {
  const db = await getMongoDb();
  if (!db) return null;

  const col = db.collection<SavedLayoutRecord>('layouts');
  const docs = await col.find({}, { projection: { _id: 0 } }).sort({ savedAt: -1 }).toArray();

  if (docs.length === 0) {
    const defaults: SavedLayoutRecord[] = seedDefaults().map((r) => ({
      ...r,
      storageSource: 'mongodb',
    }));
    if (defaults.length > 0) {
      await col.insertMany(defaults.map((d) => ({ ...d })));
      for (const rec of defaults) {
        await persistAuxiliaryCollections(db, rec.layout, rec.validation, rec.savedAt);
      }
    }
    return defaults;
  }

  return docs.map((d) => ({
    id: String(d.id),
    name: String(d.name),
    layout: d.layout as HabitatLayout,
    validation: d.validation as ValidationResult,
    savedAt: String(d.savedAt),
    storageSource: 'mongodb',
  }));
}

async function persistAuxiliaryCollections(
  db: Db,
  layout: HabitatLayout,
  validation: ValidationResult,
  timestamp: string
) {
  await db.collection('missions').updateOne(
    { id: { $eq: String(layout.mission.id) } },
    {
      $set: {
        id: String(layout.mission.id),
        name: layout.mission.name,
        crewSize: layout.mission.crewSize,
        missionDays: layout.mission.missionDays,
        habitatShape: layout.mission.habitatShape,
        config: layout.mission,
        updatedAt: timestamp,
      },
    },
    { upsert: true }
  );

  await db.collection('layout_versions').insertOne({
    id: `ver-${layout.id}-${layout.version}-${Date.now().toString(36)}`,
    layoutId: String(layout.id),
    version: layout.version || 1,
    snapshot: layout,
    createdAt: timestamp,
  });

  await db.collection('analysis_results').insertOne({
    id: `res-${layout.id}-${Date.now().toString(36)}`,
    layoutId: String(layout.id),
    totalScore: validation.totalScore,
    categoryScores: validation.categoryScores,
    issues: validation.issues,
    volumeStats: validation.volumeStats,
    analyzedAt: timestamp,
  });
}

export async function saveMongoLayout(record: SavedLayoutRecord): Promise<SavedLayoutRecord | null> {
  const db = await getMongoDb();
  if (!db) return null;

  const mongoRecord: SavedLayoutRecord = {
    ...record,
    storageSource: 'mongodb',
  };

  await db.collection('layouts').updateOne(
    { id: { $eq: String(mongoRecord.id) } },
    { $set: mongoRecord },
    { upsert: true }
  );

  await persistAuxiliaryCollections(
    db,
    mongoRecord.layout,
    mongoRecord.validation,
    mongoRecord.savedAt
  );

  return mongoRecord;
}

export async function getMongoLayoutById(id: string): Promise<SavedLayoutRecord | null> {
  const db = await getMongoDb();
  if (!db) return null;

  const doc = await db
    .collection('layouts')
    .findOne({ id: { $eq: String(id) } }, { projection: { _id: 0 } });
  if (!doc) return null;

  return {
    id: String(doc.id),
    name: String(doc.name),
    layout: doc.layout as HabitatLayout,
    validation: doc.validation as ValidationResult,
    savedAt: String(doc.savedAt),
    storageSource: 'mongodb',
  };
}

export async function deleteMongoLayout(id: string): Promise<boolean | null> {
  const db = await getMongoDb();
  if (!db) return null;

  const res = await db.collection('layouts').deleteOne({ id: { $eq: String(id) } });
  return res.deletedCount > 0;
}

export async function closeMongoClient() {
  if (client) {
    await client.close();
    client = null;
    dbInstance = null;
  }
}
