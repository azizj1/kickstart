import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The app is served from the root of kickstart.day. Without a custom domain, GitHub Pages serves it
// from "/<repo name>/", and BASE_PATH in the deploy workflow has to match.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
});
