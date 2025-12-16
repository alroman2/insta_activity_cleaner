// src/logger/defaults.ts (optional)
import { logConfig } from "./config";

// Call once at app bootstrap:
export function applyDefaultLogLevels() {
  logConfig.reset({
    "*": "warn",
    "FSM": "debug",
    "StateManager": "debug",
    "ClickCore": "debug",
    "Cleaner": "debug",
    "ClickerService": "debug",
    "TileSelector": "debug",
    "AutoSelect": "debug",
    "ScrollService": "debug",
    "TileFinder": "debug",
    "ButtonInteractor": "debug"
    
  });
}
