import { defineConfig } from 'vite';

export default defineConfig({
  // GitHub Pages serves a project site from /<repo>/, so every asset URL has
  // to carry that prefix. Getting this wrong is the usual reason a Pages build
  // loads a blank page with 404s in the console.
  base: '/impostor/',
  build: { outDir: 'dist', target: 'es2022' },
});
