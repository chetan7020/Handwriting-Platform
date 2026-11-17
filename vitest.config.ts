import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          include: [
            "apps/api/**/*.test.ts",
            "apps/worker/**/*.test.ts",
            "packages/**/*.test.ts",
          ],
          environment: "node",
        },
      },
      {
        plugins: [react({})],
        test: {
          name: "web",
          include: ["apps/web/**/*.test.tsx"],
          environment: "jsdom",
        },
      },
    ],
  },
});
