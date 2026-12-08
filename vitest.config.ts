import { transformWithEsbuild, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

function transformTsx(): Plugin {
  return {
    name: "transform-tsx",
    enforce: "pre",
    async transform(code, id) {
      if (!id.endsWith(".tsx")) return null;
      const result = await transformWithEsbuild(code, id, {
        loader: "tsx",
        jsx: "automatic",
      });
      return { code: result.code, map: result.map };
    },
  };
}

export default defineConfig({
  plugins: [transformTsx()],
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
