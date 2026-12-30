/**
 * Configures Vite and the React plugin for local development
 * and production builds of the bird species matcher.
 */

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
});
