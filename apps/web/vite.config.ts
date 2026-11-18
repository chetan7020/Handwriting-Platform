import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/v1": process.env.HANDWRITING_WEB_API ?? "http://127.0.0.1:3000",
    },
  },
  preview: {
    proxy: {
      "/v1": process.env.HANDWRITING_WEB_API ?? "http://127.0.0.1:3000",
    },
  },
});
