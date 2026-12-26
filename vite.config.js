import { defineConfig } from 'vite';
import { resolve } from 'path';
import fs from 'fs';
import { ViteImageOptimizer } from 'vite-plugin-image-optimizer';

/**
 * Local dev server middleware plugin to emulate Vercel Serverless Function (/api/contact)
 * during `npm run dev` so form testing works immediately on local dev and tunnels.
 */
function vercelApiDevPlugin() {
  return {
    name: 'vercel-api-dev',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url && (req.url === '/api/contact' || req.url.startsWith('/api/contact?'))) {
          try {
            // Load .env variables into process.env if not loaded yet
            if ((!process.env.EMAIL_SERVICE_API_KEY || !process.env.CONTACT_EMAIL) && fs.existsSync('.env')) {
              const envContent = fs.readFileSync('.env', 'utf8');
              envContent.split('\n').forEach(line => {
                const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
                if (m) {
                  let v = (m[2] || '').trim();
                  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
                    v = v.slice(1, -1);
                  }
                  process.env[m[1]] = v;
                }
              });
            }

            const { default: handler } = await import('./api/contact.js');
            return await handler(req, res);
          } catch (err) {
            console.error('[Vite Dev API Error]:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ success: false, error: err.message }));
          }
        }
        next();
      });
    }
  };
}

/**
 * The gallery pages carry page-local inline CSS after /src/style.css. Keep the
 * standalone-only bottom-stack correction injected after that page CSS so it
 * cannot be silently overridden by the older mobile sizing rules.
 */
function pwaGalleryBottomStackPlugin() {
  const css = `
    @media (display-mode: standalone) and (max-width: 1024px) and (orientation: portrait) {
      /* Restore the proven Lighting selector specificity and apply it to every
         collection page that has the shared description + dash elements. */
      body:has(#dashes-container) main > div {
        position: relative !important;
        height: 100dvh !important;
        min-height: 100svh !important;
        max-height: 100dvh !important;
        overflow: hidden !important;
      }

      body:has(#dashes-container) main > div > div.bottom-0 {
        position: absolute !important;
        inset-inline: 0 !important;
        inset-block-end: 0 !important;
        top: auto !important;
        z-index: 60 !important;
        display: flex !important;
        flex-direction: column !important;
        justify-content: flex-end !important;
        align-items: center !important;
        box-sizing: border-box !important;
        width: 100% !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        /* Use the real viewport edge; safe-area is added only when Android exposes it. */
        padding: 8px 14px calc(16px + env(safe-area-inset-bottom, 0px)) !important;
        gap: 8px !important;
        overflow: visible !important;
      }

      body:has(#dashes-container) main > div #slider-desc {
        display: block !important;
        position: relative !important;
        flex: 0 1 auto !important;
        box-sizing: border-box !important;
        width: 100% !important;
        max-width: min(100%, 680px) !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        margin: 0 !important;
        overflow: visible !important;
        white-space: normal !important;
        overflow-wrap: anywhere !important;
        text-overflow: clip !important;
        line-height: 1.38 !important;
      }

      body:has(#dashes-container) main > div #dashes-container {
        position: relative !important;
        inset: auto !important;
        transform: none !important;
        display: flex !important;
        flex: 0 0 14px !important;
        align-items: center !important;
        justify-content: center !important;
        box-sizing: border-box !important;
        width: min(100%, 320px) !important;
        height: 14px !important;
        min-height: 14px !important;
        max-height: 14px !important;
        margin: 0 !important;
        padding: 0 16px !important;
        gap: 8px !important;
        overflow: visible !important;
        visibility: visible !important;
        opacity: 1 !important;
      }

      body:has(#dashes-container) main > div #dashes-container > * {
        visibility: visible !important;
        opacity: 1 !important;
      }

      body:has(#dashes-container) main > div #dashes-container > .dash-dot {
        display: block !important;
        flex: 1 1 0% !important;
        min-width: 2px !important;
        max-width: 10px !important;
        height: 2px !important;
      }

      /* Thumbnails follow the measured caption+dashes height, not a guessed
         Android navigation-bar size. Their dimensions remain untouched. */
      body:has(#product-gallery-thumbs) main > div #product-gallery-thumbs {
        bottom: var(--turath-pwa-stack-clearance, 0px) !important;
        transform: translateX(-50%) !important;
      }
    }
  `;

  return {
    name: 'pwa-gallery-bottom-stack-restored-specificity',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!html.includes('id="slider-desc"') || !html.includes('id="dashes-container"')) {
          return html;
        }
        return html.replace('</head>', `<style id="turath-pwa-gallery-bottom-stack-restored">${css}</style>\n<script id="turath-pwa-bottom-stack-measure">
(function () {
  if (!window.matchMedia ||
      !window.matchMedia('(display-mode: standalone)').matches ||
      !window.matchMedia('(max-width: 1024px) and (orientation: portrait)').matches) return;
  function init() {
    const overlay = document.querySelector('main > div > div.bottom-0');
    const thumbs = document.getElementById('product-gallery-thumbs');
    if (!overlay || !thumbs) return;
    let frame = 0;
    const measure = function () {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(function () {
        const height = overlay.getBoundingClientRect().height;
        if (height > 0) {
          document.documentElement.style.setProperty('--turath-pwa-stack-clearance', Math.ceil(height + 12) + 'px');
        }
      });
    };
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(measure);
      window.__turathPwaBottomStackObserver = observer;
      observer.observe(overlay);
      const description = document.getElementById('slider-desc');
      const dashes = document.getElementById('dashes-container');
      if (description) observer.observe(description);
      if (dashes) observer.observe(dashes);
    }
    window.addEventListener('resize', measure, { passive: true });
    window.addEventListener('orientationchange', measure, { passive: true });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', measure, { passive: true });
    measure();
    requestAnimationFrame(measure);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
</script>\n</head>`);
      }
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [
    vercelApiDevPlugin(),
    pwaGalleryBottomStackPlugin(),
    // Preview builds validate pages and SEO without the CPU-heavy public-image optimization pass.
    ...(process.env.VERCEL_ENV === 'preview' ? [] : [
      ViteImageOptimizer({
      test: /\.(jpe?g|png|gif|tiff|webp|svg|avif)$/i,
      includePublic: true,
      logStats: true,
      ansiColors: true,
      svg: {
        multipass: true,
        plugins: [
          {
            name: 'preset-default',
            params: {
              overrides: {
                cleanupNumericValues: false,
                removeViewBox: false,
              },
            },
          },
        ],
      },
      png: {
        quality: 80,
        compressionLevel: 8,
      },
      jpeg: {
        quality: 75,
        progressive: true,
        mozjpeg: true,
      },
      jpg: {
        quality: 75,
        progressive: true,
        mozjpeg: true,
      },
      webp: {
        lossless: false,
        quality: 75,
        effort: 4,
      },
      avif: {
        lossless: false,
        quality: 70,
        effort: 4,
      },
      })
    ])
  ],
  build: {
    minify: 'esbuild',
    cssMinify: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        privacy: resolve(__dirname, 'privacy.html'),
        ar: resolve(__dirname, 'ar.html'),
        lighting: resolve(__dirname, 'lighting.html'),
        mirrors: resolve(__dirname, 'mirrors.html'),
        tables: resolve(__dirname, 'tables.html'),
        handles: resolve(__dirname, 'handles.html'),
        handrails: resolve(__dirname, 'handrails.html'),
        decor: resolve(__dirname, 'decor.html'),
        wallArt: resolve(__dirname, 'wall-art.html'),
        partitions: resolve(__dirname, 'partitions.html'),
        tableware: resolve(__dirname, 'tableware.html'),
        action: resolve(__dirname, 'action.html'),
        masterpieces: resolve(__dirname, 'masterpieces.html'),
        lightingAr: resolve(__dirname, 'lighting-ar.html'),
        mirrorsAr: resolve(__dirname, 'mirrors-ar.html'),
        tablesAr: resolve(__dirname, 'tables-ar.html'),
        handlesAr: resolve(__dirname, 'handles-ar.html'),
        handrailsAr: resolve(__dirname, 'handrails-ar.html'),
        decorAr: resolve(__dirname, 'decor-ar.html'),
        wallArtAr: resolve(__dirname, 'wall-art-ar.html'),
        partitionsAr: resolve(__dirname, 'partitions-ar.html'),
        tablewareAr: resolve(__dirname, 'tableware-ar.html'),
        actionAr: resolve(__dirname, 'action-ar.html'),
        masterpiecesAr: resolve(__dirname, 'masterpieces-ar.html')
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('gsap')) {
              return 'vendor-gsap';
            }
            return 'vendor';
          }
        }
      }
    }
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    cors: true,
    watch: {
      usePolling: true,
      interval: 1000,
      ignored: ['**/public/video/**', '**/*.mp4', '**/scratch/**', '**/*.tmp', '**/*.png', '**/*.jpg']
    }
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    cors: true
  }
});
