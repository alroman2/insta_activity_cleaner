import { createLogger } from "../../../logger";

export type TileMetaData = {
    selected: boolean;
    lastSeen: number | null;
};

export interface ITileStore {
    touch(key: string, meta?: Partial<TileMetaData>): Promise<void>;
    markSelected(key: string, selected: boolean): Promise<void>;
    remove(key: string): Promise<void>;
    clear(): Promise<void>;
    getAllKeys(): Promise<string[]>;
    getUnselected(limit?: number): Promise<string[]>; 
    getMetaData(key: string): Promise<TileMetaData | null>;
    size(): Promise<number>;
    pruneOlderThan(ms: number): Promise<number>; // returns number of entries removed
};

const log = createLogger("TileStore");

export class InMemoryTileStore implements ITileStore {
    private m = new Map<string, TileMetaData>();

    /**
     * Touch or create an entry with the given key, updating its metadata.
     * If the entry does not exist, it is created with the current timestamp and given metadata.
     * If it exists, its lastSeen timestamp is updated to now, and any provided metadata fields are updated.
     * @param key 
     * @param meta 
     */
    async touch(key: string, meta: Partial<TileMetaData> = {}): Promise<void> {
        const cur = this.m.get(key) ?? { selected: false, lastSeen: 0 };
        const entry = { selected: cur.selected, lastSeen: Date.now(), ...meta };
        this.m.set(key, entry);
        log.info('touch', { key, entry });
    }

    /**
     * Mark an entry as selected or unselected.
     * @param key 
     * @param selected 
     */
    async markSelected(key: string, selected: boolean): Promise<void> {
        const cur = this.m.get(key) ?? { selected: false, lastSeen: Date.now() };
        const entry = { ...cur, selected };
        this.m.set(key, entry);
        log.info('markSelected', { key, selected });
    }

    async remove(key: string): Promise<void> {
        const existed = this.m.delete(key);
        log.info('remove', { key, existed });
    }
    async clear(): Promise<void> {
        this.m.clear();
        log.info('clear');
    }

    async getAllKeys(): Promise<string[]> {
        const keys = Array.from(this.m.keys());
        log.info('getAllKeys', { count: keys.length });
        return keys;
    }

    async getUnselected(limit = Infinity): Promise<string[]> {
        const out: string[] = [];
        for (const [k, v] of this.m) {
            if (!v.selected) {
                out.push(k);
                if (out.length >= limit) break;
            }
        }
        log.info('getUnselected', { limit, found: out.length });
        return out;
    }

    async getMetaData(key: string): Promise<TileMetaData | null> {
        const md = this.m.get(key) ?? null;
        log.info('getMetaData', { key, meta: md });
        return md;
    }

    async size(): Promise<number> { const s = this.m.size; log.info('size', { size: s }); return s; }

    async pruneOlderThan(ms: number){
        const cutoff = Date.now() - ms;
        let removed = 0;
        for (const [k, v] of this.m) {
            if (v.lastSeen !== null && v.lastSeen < cutoff) {
                this.m.delete(k);
                removed++;
            }
        }
        log.info('pruneOlderThan', { ms, removed });
        return removed;
    }
}

// TODO: Implement a ChromeStorageTileStore for persistence across sessions
