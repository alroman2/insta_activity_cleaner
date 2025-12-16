// src/logger/config.ts
export type LogLevel = "silent" | "error" | "warn" | "info" | "debug" | "trace";

const LEVELS: Record<LogLevel, number> = {
  silent: 99,
  error: 40,
  warn: 30,
  info: 20,
  debug: 10,
  trace: 0,
};

type Pattern = string; // supports "*" wildcards, e.g. "Tile*", "*Service"

export type LogConfigSnapshot = {
  patterns: Record<Pattern, LogLevel>; // e.g. { "*": "warn", "AutoSelect": "info", "Tile*": "debug" }
};

const LS_KEY = "log:patterns";
const CHANNEL = "log-config";

function globToRegExp(glob: string): RegExp {
  const esc = (s: string) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  return new RegExp("^" + glob.split("*").map(esc).join(".*") + "$");
}

function bestMatch(ns: string, patterns: Record<Pattern, LogLevel>): LogLevel | undefined {
  // Prefer exact, then longest matching glob, else undefined
  if (patterns[ns]) return patterns[ns];
  let best: { len: number; lvl: LogLevel } | null = null;
  for (const [pat, lvl] of Object.entries(patterns)) {
    if (pat === ns) continue;
    const re = globToRegExp(pat);
    if (re.test(ns)) {
      if (!best || pat.length > best.len) best = { len: pat.length, lvl };
    }
  }
  return best?.lvl ?? patterns["*"];
}

type ChangeListener = (snap: LogConfigSnapshot) => void;

class LogConfig {
  private _patterns: Record<Pattern, LogLevel> = { "*": "warn" };
  private listeners = new Set<ChangeListener>();
  private bc: BroadcastChannel | null = null;

  constructor() {
    // Load persisted state
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) this._patterns = JSON.parse(raw);
    } catch {}
    // Parse ?log= spec if present (dev convenience):  TileSelector=debug,Auto*=info,*=warn
    try {
      const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
      const spec = q?.get("log");
      if (spec) this.applySpec(spec);
    } catch {}
    // Cross-tab sync
    try {
      this.bc = new BroadcastChannel(CHANNEL);
      this.bc.onmessage = (ev) => {
        if (ev?.data?.type === "logcfg:update") {
          this._patterns = ev.data.patterns;
          this.notify();
        }
      };
    } catch {
      // BroadcastChannel not supported – fine.
    }
  }

  snapshot(): LogConfigSnapshot {
    return { patterns: { ...this._patterns } };
  }

  getLevel(ns: string, fallback: LogLevel): LogLevel {
    return bestMatch(ns, this._patterns) ?? fallback;
  }

  set(pattern: Pattern, level: LogLevel): void {
    this._patterns = { ...this._patterns, [pattern]: level };
    this.persistAndBroadcast();
  }

  remove(pattern: Pattern): void {
    const { [pattern]: _omit, ...rest } = this._patterns;
    this._patterns = rest;
    this.persistAndBroadcast();
  }

  reset(defaults: Record<Pattern, LogLevel> = { "*": "warn" }): void {
    this._patterns = { ...defaults };
    this.persistAndBroadcast();
  }

  applySpec(spec: string): void {
    // e.g. "*=warn,Tile*=debug,AutoSelect=info"
    const next = { ...this._patterns };
    for (const part of spec.split(",").map(s => s.trim()).filter(Boolean)) {
      const [pat, lvl] = part.split("=").map(s => s.trim());
      if (!pat || !lvl) continue;
      if ((LEVELS as any)[lvl] === undefined) continue;
      next[pat] = lvl as LogLevel;
    }
    this._patterns = next;
    this.persistAndBroadcast();
  }

  onChange(fn: ChangeListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify() {
    const snap = this.snapshot();
    this.listeners.forEach(fn => fn(snap));
  }

  private persistAndBroadcast() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(this._patterns)); } catch {}
    try { this.bc?.postMessage({ type: "logcfg:update", patterns: this._patterns }); } catch {}
    this.notify();
  }
}

export const logConfig = new LogConfig();

// Optional: expose a tiny helper for dev consoles
;(globalThis as any).__LOGCFG = {
  get: () => logConfig.snapshot(),
  set: (pat: string, lvl: LogLevel) => logConfig.set(pat, lvl),
  remove: (pat: string) => logConfig.remove(pat),
  reset: (defs?: Record<Pattern, LogLevel>) => logConfig.reset(defs),
  apply: (spec: string) => logConfig.applySpec(spec),
};
