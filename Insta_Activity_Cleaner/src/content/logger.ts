// src/logger/index.ts
import { logConfig, LogLevel } from "./config";

type LogFn = (...args: any[]) => void;

export type Logger = {
  level(): LogLevel;
  setLevel(level: LogLevel): void; // overrides namespace via config.set(ns, level)
  debug: LogFn;
  info: LogFn;
  warn: LogFn;
  error: LogFn;
};

const LEVEL_TO_CONSOLE: Record<Exclude<LogLevel, "silent" | "trace">, keyof Console> = {
  error: "error",
  warn: "warn",
  info: "info",
  debug: "log",
};

export function createLogger(ns: string, fallback: LogLevel = "warn"): Logger {
  const should = (lvl: LogLevel) =>
    (LEVELS[logConfig.getLevel(ns, fallback)] ?? 99) <= (LEVELS[lvl] ?? 99);

  const emit = (lvl: Exclude<LogLevel, "silent" | "trace">, args: any[]) => {
    if (!should(lvl)) return;
    const prefix = `[${ns}]`;
    // eslint-disable-next-line no-console
    console[LEVEL_TO_CONSOLE[lvl]](prefix, ...args);
  };

  return {
    level: () => logConfig.getLevel(ns, fallback),
    setLevel: (level: LogLevel) => logConfig.set(ns, level),
    debug: (...a) => emit("debug", a),
    info:  (...a) => emit("info", a),
    warn:  (...a) => emit("warn", a),
    error: (...a) => emit("error", a),
  };
}

// local copy of LEVELS so we don't export it
const LEVELS: Record<LogLevel, number> = {
  silent: 99,
  error: 40,
  warn: 30,
  info: 20,
  debug: 10,
  trace: 0,
};
