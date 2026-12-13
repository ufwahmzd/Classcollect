import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The site is served from https://<user>.github.io/Classcollect/
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
});
