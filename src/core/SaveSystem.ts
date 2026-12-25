import {
  CURRENT_SAVE_SCHEMA_VERSION,
  SaveData,
  SaveDataSchema,
  createDefaultSaveData,
} from '../schemas/save';
import { GAME_CONFIG } from './Config';
import { readSave, type SaveProblem } from './saveRecovery';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

class MemoryStorage implements StorageLike {
  private readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

function resolveDefaultStorage(): StorageLike {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      // Read only: a full quota must not hide an existing save.
      window.localStorage.getItem('__rfc_city_probe__');
      return window.localStorage;
    }
  } catch {
    // Fallback to in-memory storage (blocked storage, restricted iframe, Node tests)
  }
  return new MemoryStorage();
}

export class SaveSystem {
  private readonly storage: StorageLike;
  private readonly key: string;
  private readonly backupKey: string;
  private state: SaveData;
  private loadProblem: { problem: SaveProblem; backedUp: boolean } | null = null;
  /** False while a damaged original could not be copied aside, so that nothing overwrites it. */
  private writable = true;

  constructor(storage?: StorageLike, key: string = GAME_CONFIG.SAVE_STORAGE_KEY) {
    this.storage = storage ?? resolveDefaultStorage();
    this.key = key;
    this.backupKey = `${key}:backup`;
    this.state = this.load();
  }

  getData(): SaveData {
    return this.state;
  }

  /** What was wrong with the stored save, if anything, so the player can be told. */
  getLoadProblem(): { problem: SaveProblem; backedUp: boolean } | null {
    return this.loadProblem;
  }

  load(): SaveData {
    this.loadProblem = null;
    this.writable = true;

    let raw: string | null;
    try {
      raw = this.storage.getItem(this.key);
    } catch {
      return createDefaultSaveData();
    }
    if (!raw) return createDefaultSaveData();

    const { data, problem } = readSave(raw);
    if (problem) {
      const backedUp = this.write(this.backupKey, raw);
      this.loadProblem = { problem, backedUp };
      this.writable = backedUp;
      if (backedUp) this.write(this.key, JSON.stringify(data));
    }
    return data;
  }

  save(next: SaveData): boolean {
    const validated = SaveDataSchema.safeParse({
      ...next,
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    });
    if (!validated.success) {
      return false;
    }
    this.state = validated.data;
    return this.writable && this.write(this.key, JSON.stringify(this.state));
  }

  update(mutator: (draft: SaveData) => SaveData): SaveData {
    const cloned = structuredClone(this.state);
    const updated = mutator(cloned);
    this.save(updated);
    return this.state;
  }

  /** Wipes the save and its backup: the player asked to start over. */
  reset(): SaveData {
    this.state = createDefaultSaveData();
    this.loadProblem = null;
    this.writable = true;
    try {
      this.storage.removeItem(this.key);
      this.storage.removeItem(this.backupKey);
    } catch {
      // Ignore storage error on reset
    }
    return this.state;
  }

  private write(key: string, value: string): boolean {
    try {
      this.storage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
}
