// Service Worker for iZeroPDF
const CACHE_NAME = 'izero-pdf-v2.6.0';

// Paths are relative to this file, so they also work when the site is in a subfolder.
// The ?v= part must match the one in the HTML files.
const STATIC_ASSETS = [
    './',
    './index.html',
    './privacy.html',
    './license.html',
    './open-source.html',
    './github.html',
    './support.html',
    './manifest.json',

    // CSS, fonts and pictures
    './css/tokens.css?v=2.6.0',
    './css/base.css?v=2.6.0',
    './css/home.css?v=2.6.0',
    './css/tools.css?v=2.6.0',
    './css/pages.css?v=2.6.0',
    './assets/fonts/izero-sans.woff2',
    './assets/fonts/material-symbols-rounded.woff2',
    './assets/img/hero-doc.webp',
    './assets/img/logo-dark.webp',
    './assets/img/logo-light.webp',
    './assets/img/orb-image.webp',
    './assets/img/orb-pen.webp',
    './assets/img/orb-shield.webp',
    './assets/img/silk-dark.webp',
    './assets/img/silk-light.webp',
    './assets/icons/favicon_io/favicon-32x32.png',

    // JavaScript
    './js/state.js?v=2.6.0',
    './js/router.js?v=2.6.0',
    './js/app.js?v=2.6.0',

    // JavaScript - Utils
    './js/utils/validators.js?v=2.6.0',
    './js/utils/fileHelpers.js?v=2.6.0',
    './js/utils/canvasHelpers.js?v=2.6.0',
    './js/utils/zipHelpers.js?v=2.6.0',
    './js/utils/downloadHelpers.js?v=2.6.0',
    './js/utils/pdfLoader.js?v=2.6.0',

    // JavaScript - Core Engines
    './js/core/pdfProcessor.js?v=2.6.0',
    './js/core/imageProcessor.js?v=2.6.0',
    './js/core/cropEngine.js?v=2.6.0',
    './js/core/mergeEngine.js?v=2.6.0',
    './js/core/splitEngine.js?v=2.6.0',
    './js/core/compressEngine.js?v=2.6.0',
    './js/core/imageConverter.js?v=2.6.0',
    './js/core/imageEditorEngine.js?v=2.6.0',
    './js/core/signEngine.js?v=2.6.0',
    './js/core/metadataEngine.js?v=2.6.0',
    './js/core/ocrEngine.js?v=2.6.0',
    './js/core/redactEngine.js?v=2.6.0',
    './js/core/bgRemovalEngine.js?v=2.6.0',
    './js/core/grayscaleEngine.js?v=2.6.0',
    './js/core/flattenEngine.js?v=2.6.0',
    './js/core/docxEngine.js?v=2.6.0',
    './js/core/nupEngine.js?v=2.6.0',
    './js/core/compareEngine.js?v=2.6.0',
    './js/core/batchEngine.js?v=2.6.0',
    './js/workers/imageWorker.js',

    // JavaScript - UI Controllers
    './js/ui/toolCatalog.js?v=2.6.0',
    './js/ui/toolShell.js?v=2.6.0',
    './js/ui/home.js?v=2.6.0',
    './js/ui/imageToPdf.js?v=2.6.0',
    './js/ui/cropTool.js?v=2.6.0',
    './js/ui/resizeTool.js?v=2.6.0',
    './js/ui/photoResizerTool.js?v=2.6.0',
    './js/ui/mergeTool.js?v=2.6.0',
    './js/ui/splitTool.js?v=2.6.0',
    './js/ui/rotateTool.js?v=2.6.0',
    './js/ui/extractTool.js?v=2.6.0',
    './js/ui/compressTool.js?v=2.6.0',
    './js/ui/lockTool.js?v=2.6.0',
    './js/ui/removePagesTool.js?v=2.6.0',
    './js/ui/pdfToJpgTool.js?v=2.6.0',
    './js/ui/organizePdfTool.js?v=2.6.0',
    './js/ui/imageConverterTool.js?v=2.6.0',
    './js/ui/imageEditorTool.js?v=2.6.0',
    './js/ui/signTool.js?v=2.6.0',
    './js/ui/metadataTool.js?v=2.6.0',
    './js/ui/ocrTool.js?v=2.6.0',
    './js/ui/redactTool.js?v=2.6.0',
    './js/ui/bgRemovalTool.js?v=2.6.0',
    './js/ui/grayscaleTool.js?v=2.6.0',
    './js/ui/flattenTool.js?v=2.6.0',
    './js/ui/pdfToDocxTool.js?v=2.6.0',
    './js/ui/nupTool.js?v=2.6.0',
    './js/ui/compareTool.js?v=2.6.0',
    './js/ui/batchTool.js?v=2.6.0',
    './js/ui/rotateImageTool.js?v=2.6.0',
    './js/ui/watermarkTool.js?v=2.6.0',

    // Libraries (CDN versions cached)
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    'https://cdn.jsdelivr.net/npm/pdf-lib-with-encrypt@1.2.1/dist/pdf-lib.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/FileSaver.js/2.0.5/FileSaver.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
    'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'
];

// Install Event - Cache static assets
self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => {
                console.log('Caching static assets...');
                return cache.addAll(STATIC_ASSETS);
            })
            .then(() => self.skipWaiting())
    );
});

// Activate Event - Clean old caches
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames
                    .filter(name => name !== CACHE_NAME)
                    .map(name => caches.delete(name))
            );
        })
        .then(() => self.clients.claim())
    );
});

// Fetch Event - Serve from cache, fallback to network
self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    
    // Skip cross-origin requests except CDN libraries
    if (url.origin !== self.location.origin && 
        !url.href.includes('cdnjs.cloudflare.com') &&
        !url.href.includes('cdn.jsdelivr.net')) {
        return event.respondWith(fetch(event.request));
    }
    
    // For HTML pages - Network first with cache fallback
    const acceptHeader = event.request.headers.get('accept') || '';
    if (acceptHeader.includes('text/html')) {
        event.respondWith(
            fetch(event.request)
                .then(response => {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then(cache => {
                        cache.put(event.request, clone);
                    });
                    return response;
                })
                .catch(() => {
                    return caches.match(event.request)
                        .then(cached => cached || caches.match('./index.html'));
                })
        );
        return;
    }
    
    // For static assets - Cache first with network fallback
    event.respondWith(
        caches.match(event.request)
            .then(cached => {
                if (cached) {
                    // Return cached version and update in background
                    fetch(event.request)
                        .then(response => {
                            caches.open(CACHE_NAME).then(cache => {
                                cache.put(event.request, response);
                            });
                        })
                        .catch(() => {});
                    return cached;
                }
                return fetch(event.request)
                    .then(response => {
                        const clone = response.clone();
                        caches.open(CACHE_NAME).then(cache => {
                            cache.put(event.request, clone);
                        });
                        return response;
                    });
            })
            .catch(() => {
                return new Response('Resource not available offline', {
                    status: 404,
                    statusText: 'Not Found'
                });
            })
    );
});