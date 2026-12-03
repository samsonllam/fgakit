/** @type {import("next").NextConfig} */
const config = process.env.FGAKIT_STANDALONE === "1" ? { output: "standalone" } : {};

export default config;
