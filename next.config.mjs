/** @type {import("next").NextConfig} */
const config = {
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"] },
    },
  },
  ...(process.env.FGAKIT_STANDALONE === "1" ? { output: "standalone" } : {}),
};

export default config;
