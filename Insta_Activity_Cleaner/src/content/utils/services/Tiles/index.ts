// Public re-exports and small in-memory TileStore scaffolding for the Tiles feature.
//
// This file is intentionally lightweight: concrete implementations (TileFinder,
// TileKeyer, Chrome-backed TileStore, TileSelector) should live in their own
// modules under this folder and be exported here for consumers.

// Types
export type TileKey = string;
export type SeenEntry = { key: TileKey; ts: number };

export type SelectBatchOptions = {
	max?: number;
	verify?: boolean;
	perClickDelayMs?: number;
};

export type SelectBatchResult = {
	attempted: number;
	selected: number;
	tilesTried: HTMLElement[];
};

// ITileStore: minimal async interface used by TileSelector
export interface ITileStore {
	getKeys(limit?: number): Promise<TileKey[]>;
	has(key: TileKey): Promise<boolean>;
	markSeen(key: TileKey): Promise<void>;
	remove(key: TileKey): Promise<void>;
	clear(): Promise<void>;
}

// Re-export helpers (implementations should be added in separate files)
// export { getTileKey, normalizeKey } from './TileKeyer';
// export { findVisibleTiles } from './TileFinder';
// export { TileSelector } from './TileSelector';
// export { ChromeStorageTileStore } from './ChromeStorageTileStore';

// --- Minimal in-memory store (useful for tests and as a default) ---
export class InMemoryTileStore implements ITileStore {
	private map = new Map<TileKey, number>();
	private order: TileKey[] = [];
	constructor(private maxEntries = 5000) {}

	async getKeys(limit = Infinity) {
		return this.order.slice(0, Math.max(0, limit));
	}

	async has(key: TileKey) {
		return this.map.has(key);
	}

	async markSeen(key: TileKey) {
		const now = Date.now();
		if (!this.map.has(key)) this.order.push(key);
		this.map.set(key, now);
		// Evict if necessary
		while (this.order.length > this.maxEntries) {
			const k = this.order.shift()!;
			this.map.delete(k);
		}
	}

	async remove(key: TileKey) {
		this.map.delete(key);
		const idx = this.order.indexOf(key);
		if (idx !== -1) this.order.splice(idx, 1);
	}

	async clear() {
		this.map.clear();
		this.order.length = 0;
	}
}

// A small convenience default instance consumers can import if they don't need
// persistence across sessions.
export const defaultInMemoryTileStore = new InMemoryTileStore();

// Consumers: import from '.../Tiles' to get all public pieces.

