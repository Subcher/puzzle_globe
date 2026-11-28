import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './', // works under https://<user>.github.io/<repo>/
  plugins: [react()],
  resolve: {
    alias: [{ find: /^(three\/webgpu|three\/tsl|h3-js)$/, replacement: fileURLToPath(new URL('./src/unused-stub.js', import.meta.url)) }],
  },
});
