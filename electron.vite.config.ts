import { resolve, join } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'url'
import { config as loadDotenv } from 'dotenv'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

// Load environment variables for build-time injection.
// Packaged Electron apps have no .env file, so values must be baked in at build time.
loadDotenv({ path: resolve(__dirname, '.env') })
if (process.env.NODE_ENV === 'production') {
  loadDotenv({ path: resolve(__dirname, '.env.production'), override: true })
}

// Conditionally create the Sentry source map upload plugin.
// Only active in production builds when SENTRY_AUTH_TOKEN is set.
// Uses dynamic import so dev builds work without @sentry/vite-plugin installed.
async function createSentryPlugin() {
  if (!process.env.SENTRY_AUTH_TOKEN || !process.env.SENTRY_ORG || !process.env.SENTRY_PROJECT) {
    return []
  }
  const { sentryVitePlugin } = await import('@sentry/vite-plugin')
  return [
    sentryVitePlugin({
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      sourcemaps: {
        filesToDeleteAfterUpload: ['**/*.js.map'],
      },
      telemetry: false,
    }),
  ]
}

// Plugin to transform Electron imports for ESM compatibility
function electronESMPlugin() {
  return {
    name: 'electron-esm-compat',
    enforce: 'post',
    generateBundle(_, bundle) {
      for (const fileName in bundle) {
        const chunk = bundle[fileName]
        if (chunk.type === 'chunk' && chunk.code) {
          // Transform: import { foo, bar } from 'electron'
          // To: import electron from 'electron'; const { foo, bar } = electron
          chunk.code = chunk.code.replace(
            /import\s*\{\s*([^}]+)\s*\}\s*from\s*['"](electron)['"]/g,
            (match, imports, module) => {
              const cleanImports = imports.trim()
              return `import ${module} from '${module}';\nconst { ${cleanImports} } = ${module}`
            }
          )
        }
      }
    }
  }
}

const sentryPlugins = await createSentryPlugin()

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin(), ...sentryPlugins],
    define: {
      __POSTHOG_API_KEY__: JSON.stringify(process.env.POSTHOG_API_KEY || ''),
      __POSTHOG_HOST__: JSON.stringify(process.env.POSTHOG_HOST || 'https://us.i.posthog.com'),
      // Bake env vars into the build — packaged app has no .env file at runtime
      'process.env.API_BASE_URL': JSON.stringify(process.env.API_BASE_URL || ''),
      'process.env.SUPABASE_URL': JSON.stringify(process.env.SUPABASE_URL || ''),
      'process.env.SUPABASE_ANON_KEY': JSON.stringify(process.env.SUPABASE_ANON_KEY || ''),
      'process.env.SUPABASE_REDIRECT_URL': JSON.stringify(process.env.SUPABASE_REDIRECT_URL || 'nimbus://auth/callback'),
      'process.env.AI_PROVIDER': JSON.stringify(process.env.AI_PROVIDER || 'gemini'),
      'process.env.SENTRY_DSN': JSON.stringify(process.env.SENTRY_DSN || ''),
      'process.env.UPDATER_GITHUB_TOKEN': JSON.stringify(process.env.UPDATER_GITHUB_TOKEN || '')
    },
    build: {
      sourcemap: true,
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'compression-worker': resolve(__dirname, 'src/main/storage/compression-worker.ts')
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs'
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@electron-toolkit/preload'] })],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts')
        }
      }
    }
  },
  renderer: {
    root: 'src/renderer',
    build: {
      sourcemap: true,
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html')
        }
      }
    },
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src')
      }
    },
    define: {
      'import.meta.env.VITE_POSTHOG_API_KEY': JSON.stringify(process.env.POSTHOG_API_KEY || ''),
      'import.meta.env.VITE_POSTHOG_HOST': JSON.stringify(process.env.POSTHOG_HOST || 'https://us.i.posthog.com'),
      'import.meta.env.VITE_SENTRY_DSN': JSON.stringify(process.env.SENTRY_DSN || ''),
      __BUILD_ENV__: JSON.stringify(process.env.NODE_ENV || 'development')
    },
    plugins: [react(), ...sentryPlugins]
  }
})
