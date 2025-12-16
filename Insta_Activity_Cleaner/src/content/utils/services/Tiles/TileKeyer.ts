import { createLogger } from "../../../logger";

export interface TileKeyer {
    key(tile: HTMLElement): string | null;
}

export class DefaultTileKeyer implements TileKeyer {
    //TODO: move logger out of instance field to outside the class
    private static readonly DATA_ATTR = 'data-igc-id';
    log = createLogger('TileKeyer');

    /**
     * Return a key for the given tile, or null if it can’t be keyed. 
     * 
     * @param tile HTMLElement - the tile element to key
     * @returns 
     */
    key(tile: HTMLElement): string | null {
        this.log.debug('key() called for tile', tile);
        this.log.debug('Attempting to extract key for, tile:', tile);
        // 1. Try to key from url image cdn key, then path
        const img = tile.querySelector<HTMLImageElement>('img[src], img[srcset]');
        this.log.debug('Found image element:', img);
        const imgUrl = img ? this.firstSrcFromImg(img) : null;
        const kFromImg = imgUrl ? this.keyFromImageUrl(imgUrl) : null;
        if (kFromImg) return kFromImg;

        this.log.debug('Failed to get key from url, for tile:', tile);

        // 2. Try to key from anchor href if present
        this.log.debug('Attempting to get key from anchor, for tile:', tile);
        const a = tile.querySelector<HTMLAnchorElement>('a[href^="/p/"], a[href^="/reel/"]');
        if (a?.href) {
            try {
                const u = new URL(a.href, location.origin);
                const p = u.pathname.replace(/\/+$/, '') || '/';
                return `${u.origin}${p}`;
            } catch { return a.getAttribute("href"); }
        }
        this.log.debug('Failed to get key from anchor, for tile:', tile);

        // 3. Fallback to custom id
        const existing = tile.getAttribute(DefaultTileKeyer.DATA_ATTR);
        if (existing) return existing;
        this.log.debug('Tile has existing data-igc-id, returning with:', existing);

        const id = `gen-${Math.random().toString(36).slice(2, 10)}`;
        tile.setAttribute(DefaultTileKeyer.DATA_ATTR, id);
        this.log.debug('Generated new data-igc-id for tile:', id);
        return id;
    }

    /**
     * A helper to extract the cdn key from an Instagram image URL.
     * @param raw 
     * @returns 
     */
    private keyFromImageUrl(raw: string): string | null {
    if (!raw) return null;
    let u: URL;

    // if no hostname, can’t parse → return path only
    try { u = new URL(raw, location.origin); } catch { return raw.split("?")[0].split("#")[0]; }

    // If Instagram includes 'ig_cache_key', that’s typically stable per media.
    const igk = u.searchParams.get("ig_cache_key");
    if (igk) {
        const base = decodeURIComponent(igk).split(".")[0]; // strip suffixes like ".3-ccb1-7"
        try {
        // Many ig_cache_key values are base64; decode for readability.
        const dec = atob(base);
        return `ig:${dec}`;
        } catch {
        return `igk:${base}`; // keep opaque if not base64
        }
    }

    // Fallback: origin + pathname (no query/hash). Good enough for CDN-stable paths.
    return `${u.origin}${u.pathname}`.replace(/\/+$/, "");
    }

    /**
     * Grab the first reasonable image URL from the tile. Prefer currentSrc to src 
     * @param img HTMLImageElement
     * @returns 
     */
    private firstSrcFromImg(img: HTMLImageElement): string | null {
    return (img as any).currentSrc || img.src || (img.srcset?.split(/\s+/)[0] ?? null);
    }
}   
