/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// Relative asset URLs so a production build loads on a GitHub Pages project
// site (https://<user>.github.io/<repo>/) and from `vite preview`.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? './' : '/',
  test: {
    // Several traffic/police simulations run tens of thousands of frames and
    // exceed Vitest's 5s default on GitHub-hosted runners.
    testTimeout: 30000,
  },
}));
