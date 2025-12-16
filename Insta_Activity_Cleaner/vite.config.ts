import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import tsconfigPaths from "vite-tsconfig-paths";
import manifest from "./manifest.json";

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    host: "127.0.0.1",      // or "0.0.0.0" if you’re in WSL/containers
    cors: true,
    hmr: {
      host: "127.0.0.1",    // be explicit so the extension knows where to connect
      clientPort: 5173,
      protocol: "ws"
    }
  },
  
  plugins: [tsconfigPaths(), crx({ manifest })]
  
});
