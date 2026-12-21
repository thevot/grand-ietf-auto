import {
  CURRENT_SAVE_SCHEMA_VERSION,
  SaveData,
  SaveDataSchema,
  createDefaultSaveData,
} from '../schemas/save';
import { GAME_CONFIG } from './Config';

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
      const probe = '__rfc_city_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return window.localStorage;
    }
  } catch {
    // Fallback to in-memory storage (Safari private mode, restricted iframe, Node tests)
  }
  return new MemoryStorage();
}

export class SaveSystem {
  private readonly storage: StorageLike;
  private readonly key: string;
  private state: SaveData;

  constructor(storage?: StorageLike, key: string = GAME_CONFIG.SAVE_STORAGE_KEY) {
    this.storage = storage ?? resolveDefaultStorage();
    this.key = key;
    this.state = this.load();
  }

  getData(): SaveData {
    return this.state;
  }

  load(): SaveData {
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) {
        return createDefaultSaveData();
      }
      const parsed: unknown = JSON.parse(raw);
      const validated = SaveDataSchema.safeParse(parsed);
      if (validated.success) {
        return validated.data;
      }
      // Corrupted or incompatible schema: preserve safety by falling back cleanly
      return createDefaultSaveData();
    } catch {
      return createDefaultSaveData();
    }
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
    try {
      this.storage.setItem(this.key, JSON.stringify(this.state));
      return true;
    } catch {
      return false;
    }
  }

  update(mutator: (draft: SaveData) => SaveData): SaveData {
    const cloned = structuredClone(this.state);
    const updated = mutator(cloned);
    this.save(updated);
    return this.state;
  }

  reset(): SaveData {
    this.state = createDefaultSaveData();
    try {
      this.storage.removeItem(this.key);
    } catch {
      // Ignore storage error on reset
    }
    return this.state;
  }
}
