import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relative base: the same build works at a site root or in a subfolder (e.g. GitHub Pages /gothic-gambit/).
  base: './',
  plugins: [react()],
});
