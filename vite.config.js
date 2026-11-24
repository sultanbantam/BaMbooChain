import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'

const REQUIRED_VITE_FIREBASE_VARS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID'
];

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  const validateFirebaseEnvPlugin = {
    name: 'validate-firebase-env',
    apply: 'build',
    buildStart() {
      const missing = REQUIRED_VITE_FIREBASE_VARS.filter(
        (key) => !String(process.env[key] || env[key] || '').trim()
      );
      if (missing.length > 0) {
        throw new Error(`Build blocked: missing required Firebase env vars: ${missing.join(', ')}`);
      }
      const projectId = String(process.env.VITE_FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || '').trim();
      if (process.env.VERCEL_ENV === 'preview' && projectId === 'bamboochain-official') {
        throw new Error('Build blocked: Vercel Preview cannot use production Firebase project bamboochain-official.');
      }
    },
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir || 'dist';
      const swPath = path.resolve(outDir, 'firebase-messaging-sw.js');
      if (fs.existsSync(swPath)) {
        let content = fs.readFileSync(swPath, 'utf8');
        for (const key of REQUIRED_VITE_FIREBASE_VARS) {
          const val = String(process.env[key] || env[key] || '').trim();
          content = content.replaceAll(`__${key}__`, val);
        }
        fs.writeFileSync(swPath, content, 'utf8');
      }
    }
  };

  return {
  base: './',
  plugins: [react(), validateFirebaseEnvPlugin],
  server: {
    proxy: {
      '/api/v1/agri': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        secure: false,
      },
      '/api/v1/market': {
        target: 'http://localhost:5002',
        changeOrigin: true,
        secure: false,
      }
    }
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('react') || id.includes('framer-motion') || id.includes('zustand')) return 'vendor-core';
            if (id.includes('firebase')) return 'vendor-firebase';
            if (id.includes('leaflet')) return 'vendor-map';
            if (id.includes('lucide-react') || id.includes('react-icons')) return 'vendor-icons';
            return 'vendor-others';
          }
        }
      }
    },
    chunkSizeWarningLimit: 1000
  }
  };
})
