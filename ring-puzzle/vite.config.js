export default {
  base: process.env.PAGES_BASE_PATH || "/",
  define: {
    __BUILD_ID__: JSON.stringify(process.env.GITHUB_SHA || process.env.BUILD_ID || "dev"),
  },
};
