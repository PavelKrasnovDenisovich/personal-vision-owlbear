export default {
  base: process.env.PAGES_BASE_PATH || "/",
  build: {
    rollupOptions: {
      input: {
        audio: "audio.html",
        gif: "gif.html",
        main: "index.html",
        background: "background.html",
        viewer: "viewer.html",
        previewExit: "preview-exit.html",
      },
    },
  },
};
