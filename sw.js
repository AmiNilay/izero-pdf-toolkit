// Service Worker for iZeroPDF
const CACHE_NAME = 'izero-pdf-v2.5.0';
const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/manifest.json',
    
    // CSS
    '/css/main.css',
    '/css/theme-light.css',
    '/css/theme-dark.css',
    
    // JavaScript - Core
    '/js/app.js',
    '/js/router.js',
    '/js/state.js',
    
    // JavaScript - Utils
    '/js/utils/validators.js',
    '/js/utils/fileHelpers.js',
    '/js/utils/canvasHelpers.js',
    '/js/utils/zipHelpers.js',
    '/js/utils/downloadHelpers.js',
    '/js/utils/pdfLoader.js',
    
    // JavaScript - Core Engines
    '/js/core/pdfProcessor.js',
    '/js/core/imageProcessor.js',
    '/js/core/cropEngine.js',
    '/js/core/mergeEngine.js',
    '/js/core/splitEngine.js',
    '/js/core/compressEngine.js',
    '/js/core/imageConverter.js',
    '/js/core/imageEditorEngine.js',
    '/js/core/signEngine.js',
    '/js/core/metadataEngine.js',
    '/js/core/ocrEngine.js',
    '/js/core/redactEngine.js',
    '/js/core/bgRemovalEngine.js',
    '/js/core/grayscaleEngine.js',
    '/js/core/flattenEngine.js',
    '/js/core/docxEngine.js',
    '/js/core/nupEngine.js',
    '/js/core/compareEngine.js',
    '/js/core/batchEngine.js',
    '/js/workers/imageWorker.js',
    
    // JavaScript - UI Controllers
    '/js/ui/imageToPdf.js',
    '/js/ui/cropTool.js',
    '/js/ui/resizeTool.js',
    '/js/ui/photoResizerTool.js',
    '/js/ui/mergeTool.js',
    '/js/ui/splitTool.js',
    '/js/ui/rotateTool.js',
    '/js/ui/extractTool.js',
    '/js/ui/compressTool.js',
    '/js/ui/lockTool.js',
    '/js/ui/removePagesTool.js',
    '/js/ui/pdfToJpgTool.js',
    '/js/ui/organizePdfTool.js',
    '/js/ui/imageConverterTool.js',
    '/js/ui/imageEditorTool.js',
    '/js/ui/signTool.js',
    '/js/ui/metadataTool.js',
    '/js/ui/ocrTool.js',
    '/js/ui/redactTool.js',
    '/js/ui/bgRemovalTool.js',
    '/js/ui/grayscaleTool.js',
    '/js/ui/flattenTool.js',
    '/js/ui/pdfToDocxTool.js',
    '/js/ui/nupTool.js',
    '/js/ui/compareTool.js',
    '/js/ui/batchTool.js',
    '/js/ui/rotateImageTool.js',
    '/js/ui/watermarkTool.js',
    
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
        !url.href.includes('cdn.jsdelivr.net') &&
        !url.href.includes('fonts.googleapis.com') &&
        !url.href.includes('fonts.gstatic.com')) {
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
                        .then(cached => cached || caches.match('/index.html'));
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