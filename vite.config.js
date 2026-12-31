import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { assertPublicEnvironment } from './scripts/public-env.mjs';

export default defineConfig(({ mode }) => {
  assertPublicEnvironment(loadEnv(mode, process.cwd(), 'VITE_'));
  return {
    plugins: [react()],
    // Libraries change less often than the app, so returning visitors keep them cached after an update.
    build: { rollupOptions: { output: { manualChunks: id => (!id.includes('node_modules') ? undefined : id.includes('@supabase') ? 'supabase' : 'react') } } },
  };
});
