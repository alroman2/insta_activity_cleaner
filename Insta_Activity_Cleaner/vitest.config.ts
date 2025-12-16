import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",     // DOM available by default
    setupFiles: [],           // add a setup file later if needed
    globals: true,
    clearMocks: true,
    coverage: {
      reporter: ["text", "html"]
    }
  }
});
