import { describe, expect, it } from 'vitest';
import { describeSaveProblem, readSave } from '../src/core/saveRecovery';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { createDefaultSaveData, type SaveData } from '../src/schemas/save';

const KEY = 'grand-ietf-auto:save:v1';
const BACKUP = `${KEY}:backup`;

function memory(initial: string | null = null): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (initial !== null) data.set(KEY, initial);
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

function progressed(): SaveData {
  const save = createDefaultSaveData();
  save.money = 9999;
  save.completedMissions = ['hello-world', 'whats-the-address'];
  return save;
}

describe('reading a damaged save', () => {
  it('resets only the invalid value and keeps the original aside', () => {
    const original = progressed();
    const raw = JSON.stringify({ ...original, records: { ...original.records, topSpeedKmh: -1 } });
    const storage = memory(raw);

    const save = new SaveSystem(storage);

    expect(save.getData().money).toBe(9999);
    expect(save.getData().completedMissions).toEqual(['hello-world', 'whats-the-address']);
    expect(save.getData().records.topSpeedKmh).toBe(0);
    expect(save.getLoadProblem()).toEqual({
      problem: { kind: 'repaired', fields: ['records.topSpeedKmh'] },
      backedUp: true,
    });
    expect(storage.data.get(BACKUP)).toBe(raw);
    expect(new SaveSystem(storage).getLoadProblem()).toBeNull();
  });

  it('drops only the bad key bindings', () => {
    const save = createDefaultSaveData();
    const { data } = readSave(
      JSON.stringify({
        ...progressed(),
        settings: {
          ...save.settings,
          keyBindings: {
            interact: [{ code: 84, label: 'T' }, { code: 'x', label: 'bad' }],
            horn: 'H',
          },
        },
      }),
    );

    expect(data.money).toBe(9999);
    expect(data.settings.keyBindings).toEqual({ interact: [{ code: 84, label: 'T' }] });
  });

  it('drops only the bad list items and map entries', () => {
    const { data, problem } = readSave(
      JSON.stringify({
        ...progressed(),
        completedMissions: ['hello-world', 7, ''],
        discoveredRfcs: [2119, -3],
        medals: { 'hello-world': { should: true, may: 'yes' }, broken: 4 },
        upgrades: { 'tcp-classic': ['tls-armor', null] },
        settings: 'loud',
      }),
    );

    expect(data.money).toBe(9999);
    expect(data.completedMissions).toEqual(['hello-world']);
    expect(data.discoveredRfcs).toEqual([2119]);
    expect(data.medals).toEqual({ 'hello-world': { should: true, may: false } });
    expect(data.upgrades).toEqual({ 'tcp-classic': ['tls-armor'] });
    expect(data.settings).toEqual(createDefaultSaveData().settings);
    expect(problem?.kind).toBe('repaired');
  });

  it('starts fresh, but keeps a copy, when the text is not a save at all', () => {
    for (const raw of ['{not-valid-json', '42', '[]', 'null']) {
      const storage = memory(raw);
      const save = new SaveSystem(storage);
      expect(save.getData()).toEqual(createDefaultSaveData());
      expect(save.getLoadProblem()?.problem.kind).toBe('unreadable');
      expect(storage.data.get(BACKUP)).toBe(raw);
    }
  });

  it('reads what it understands from a newer version', () => {
    const raw = JSON.stringify({ ...progressed(), schemaVersion: 7, somethingNew: true });
    const storage = memory(raw);
    const save = new SaveSystem(storage);

    expect(save.getData().money).toBe(9999);
    expect(save.getData().schemaVersion).toBe(1);
    expect(save.getLoadProblem()?.problem).toEqual({ kind: 'newer', version: 7 });
    expect(storage.data.get(BACKUP)).toBe(raw);
  });

  it('never overwrites an original it could not copy aside', () => {
    const raw = JSON.stringify({ ...progressed(), money: -1 });
    const storage = memory(raw);
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };

    const save = new SaveSystem(storage);
    save.update((draft) => {
      draft.money = 40;
      return draft;
    });

    expect(save.getData().money).toBe(40);
    expect(save.getData().completedMissions).toHaveLength(2);
    expect(save.getLoadProblem()?.backedUp).toBe(false);
    expect(storage.data.get(KEY)).toBe(raw);
  });

  it('runs migrations from the stored version up to the current one', () => {
    const { data } = readSave(JSON.stringify({ schemaVersion: 0, coins: 77 }), {
      0: ({ coins, ...rest }) => ({ ...rest, money: coins }),
    });
    expect(data.money).toBe(77);
  });

  it('reports nothing for a healthy save, including one from before newer fields', () => {
    expect(readSave(JSON.stringify(progressed())).problem).toBeNull();
    expect(readSave(JSON.stringify({ schemaVersion: 1, money: 420 })).problem).toBeNull();
  });

  it('removes the backup when the player resets their progress', () => {
    const storage = memory('{broken');
    const save = new SaveSystem(storage);
    expect(storage.data.has(BACKUP)).toBe(true);

    save.reset();
    expect(storage.data.size).toBe(0);
    expect(save.getLoadProblem()).toBeNull();
  });

  it('tells the player what happened', () => {
    expect(describeSaveProblem({ kind: 'unreadable' }, true)).toContain('backup copy');
    expect(describeSaveProblem({ kind: 'repaired', fields: [] }, true)).toContain('has been reset');
    expect(describeSaveProblem({ kind: 'newer', version: 2 }, true)).toContain('newer version');
    expect(describeSaveProblem({ kind: 'unreadable' }, false)).toContain('will not be saved');
  });
});
