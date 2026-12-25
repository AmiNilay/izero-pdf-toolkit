/**
 * iZeroPDF - Main Application
 * Premium Offline PDF & Image Toolkit
 */

(function() {
    'use strict';

    // ============================================
    // APPLICATION CONFIG
    // ============================================
    const APP = {
        name: 'iZeroPDF',
        version: '2.5.0',
        tagline: 'Your PDF & Image Toolkit',
        cacheKey: 'izero-pdf-cache-consent'
    };

    // ============================================
    // DOM READY
    // ============================================
    document.addEventListener('DOMContentLoaded', function() {
        console.log(APP.name + ' v' + APP.version + ' - ' + APP.tagline);
        console.log('100% Private - All processing runs locally in your browser');
        
        // Check cache consent first
        checkCacheConsent();
    });

    // ============================================
    // CACHE CONSENT SYSTEM
    // ============================================
    function checkCacheConsent() {
        const consent = localStorage.getItem(APP.cacheKey);
        
        if (consent === 'accepted') {
            initializeApp(true);
        } else if (consent === 'declined') {
            initializeApp(false);
        } else {
            showCacheDialog();
        }
    }

    // The site works while the question is open. Nothing is stored until it is answered.
    function showCacheDialog() {
        initializeApp(false);

        const dialog = document.getElementById('cacheConsentDialog');
        if (!dialog) return;
        dialog.hidden = false;

        function answer(value) {
            localStorage.setItem(APP.cacheKey, value);
            dialog.hidden = true;
        }

        document.getElementById('acceptCacheBtn').addEventListener('click', function() {
            answer('accepted');
            registerServiceWorker();
            showToast('success', 'Saving a copy of the site for offline use.');
        });
        document.getElementById('declineCacheBtn').addEventListener('click', function() {
            answer('declined');
            showToast('info', 'No copy saved. Every tool still works while you are online.');
        });
    }

    // ============================================
    // APP INITIALIZATION
    // ============================================
    function initializeApp(cacheEnabled) {
        // Initialize Router
        if (typeof Router !== 'undefined') {
            Router.init();
        }
        
        // Initialize Theme Manager
        ThemeManager.init();
        
        // Initialize Service Worker (only if cache accepted)
        if (cacheEnabled) {
            registerServiceWorker();
        }
        
        // Initialize Universal Click-to-Browse on all upload zones
        initUploadAreas();
        
        // Check Browser Compatibility
        checkBrowserSupport();
        
        // Log System Info
        logSystemInfo();
        
        console.log('Cache enabled: ' + cacheEnabled);
    }

    // ============================================
    // UNIVERSAL CLICK-TO-BROWSE UPLOAD AREAS
    // ============================================
    // This is the only place that opens a picker for an upload zone. It runs in the
    // capture phase and stops the click there, because many tools also have their own
    // click handlers on the zone and its button, and each would open another picker.
    function initUploadAreas() {
        let lastUploadTriggerTime = 0;
        let isOpening = false;

        document.addEventListener('click', function(e) {
            const dropzone = e.target.closest('.upload-area, .upload-dropzone');
            if (!dropzone || isOpening) return;

            // Do not intercept if user clicked interactive elements inside (like remove file, actions, selects)
            if (e.target.closest('a, select, textarea, input:not([type="file"]), .remove-file-btn, .file-item, .btn-action')) {
                return;
            }

            const fileInput = dropzone.querySelector('input[type="file"]');
            if (!fileInput) return;

            e.stopPropagation();

            // A click on the input itself (e.g. input.click() in a tool) already opens its picker
            if (e.target.matches('input[type="file"]')) return;

            // Debounce to prevent multiple dialog triggers
            const now = Date.now();
            if (now - lastUploadTriggerTime < 350) return;
            lastUploadTriggerTime = now;

            isOpening = true;
            try {
                // Folder zones have a button that prefers the directory picker over the input
                const folderBtn = fileInput.webkitdirectory && dropzone.querySelector('button');
                if (folderBtn) {
                    folderBtn.dispatchEvent(new MouseEvent('click', { cancelable: true }));
                } else {
                    fileInput.click();
                }
            } finally {
                isOpening = false;
            }
        }, true);
    }

    // Tools call this after each conversion. Nothing displays a count any more, so it does nothing.
    window.incrementFileCount = function() {};

    // ============================================
    // REGISTER SERVICE WORKER - FIXED!
    // ============================================
    function registerServiceWorker() {
        if ('serviceWorker' in navigator) {
            // ✅ FIXED: Use the correct path based on current location
            const currentPath = window.location.pathname;
            let swPath = '/sw.js';
            
            // If we're in a subfolder, use the subfolder path
            if (currentPath.includes('/i-Zero-PDF/')) {
                swPath = '/i-Zero-PDF/sw.js';
            } else if (currentPath.includes('/izero-pdf-toolkit/')) {
                swPath = '/izero-pdf-toolkit/sw.js';
            } else if (currentPath.includes('/izero/')) {
                swPath = '/izero/sw.js';
            }
            
            console.log('Registering Service Worker at:', swPath);
            
            navigator.serviceWorker
                .register(swPath)
                .then(function(registration) {
                    console.log('Service Worker registered successfully from:', swPath);
                })
                .catch(function(err) {
                    console.warn('Service Worker registration failed:', err);
                    // Don't redirect on failure - just log it
                });
        }
    }

    // ============================================
    // BROWSER COMPATIBILITY
    // ============================================
    function checkBrowserSupport() {
        const requirements = {
            'File API': 'File' in window,
            'Blob': 'Blob' in window,
            'URL API': 'URL' in window && 'createObjectURL' in URL,
            'Canvas': 'HTMLCanvasElement' in window,
            'WebAssembly': 'WebAssembly' in window,
            'ES6': typeof Promise !== 'undefined'
        };
        
        const missing = Object.entries(requirements)
            .filter(function(item) { return !item[1]; })
            .map(function(item) { return item[0]; });
        
        if (missing.length > 0) {
            console.warn('Missing browser features:', missing);
        } else {
            console.log('All required features supported');
        }
    }

    // ============================================
    // SYSTEM INFO
    // ============================================
    function logSystemInfo() {
        const info = {
            app: APP.name,
            version: APP.version,
            userAgent: navigator.userAgent,
            platform: navigator.platform,
            language: navigator.language,
            onLine: navigator.onLine,
            hardwareConcurrency: navigator.hardwareConcurrency || 'unknown',
            deviceMemory: navigator.deviceMemory || 'unknown',
            touchSupport: 'ontouchstart' in window,
            screenSize: screen.width + 'x' + screen.height
        };
        
        console.log('System Info:', info);
    }

    // ============================================
    // THEME MANAGER
    // ============================================
    window.ThemeManager = {
        // The page head has already set the theme: the saved one, or the system's
        init: function() {
            this.showTheme(this.getCurrentTheme());
            
            const toggle = document.getElementById('themeToggle');
            if (toggle) {
                toggle.addEventListener('click', function() {
                    const current = ThemeManager.getCurrentTheme();
                    const next = current === 'light' ? 'dark' : 'light';
                    ThemeManager.setTheme(next);
                });
            }
        },
        
        getCurrentTheme: function() {
            return document.documentElement.getAttribute('data-theme') || 'light';
        },
        
        setTheme: function(theme) {
            localStorage.setItem('izero-pdf-theme', theme);
            this.showTheme(theme);
        },
        
        showTheme: function(theme) {
            document.documentElement.setAttribute('data-theme', theme);
            
            const metaTheme = document.querySelector('meta[name="theme-color"]');
            if (metaTheme) {
                metaTheme.content = theme === 'light' ? '#F6F9FF' : '#070C1D';
            }
            
            console.log('Theme set to: ' + theme);
        }
    };

    // ============================================
    // TOAST SYSTEM
    // ============================================
    window.showToast = function(type, message, duration) {
        duration = duration || 4000;
        
        const container = document.getElementById('toastContainer');
        if (!container) return;
        
        const toast = document.createElement('div');
        toast.className = 'toast ' + type;
        
        toast.textContent = message;
        
        container.appendChild(toast);
        if (container.children.length > 3) container.firstElementChild.remove();
        
        setTimeout(function() {
            toast.classList.add('leaving');
            setTimeout(function() {
                if (toast.parentNode) {
                    toast.remove();
                }
            }, 300);
        }, duration);
    };

    // ============================================
    // PROGRESS SYSTEM
    // ============================================
    window.showProgress = function(show, percentage, text) {
        percentage = percentage || 0;
        text = text || '';
        
        const container = document.querySelector('.progress-container');
        const bar = document.querySelector('.progress-bar');
        const textEl = document.querySelector('.progress-text');
        
        if (!container) {
            const main = document.querySelector('main');
            if (main) {
                const newContainer = document.createElement('div');
                newContainer.className = 'progress-container';
                newContainer.innerHTML = '<div class="progress-bar"></div><div class="progress-text"></div>';
                main.appendChild(newContainer);
                return window.showProgress(show, percentage, text);
            }
            return;
        }
        
        if (show) {
            container.classList.add('active');
            if (bar) bar.style.width = Math.min(100, percentage) + '%';
            if (textEl) textEl.textContent = text || Math.round(percentage) + '%';
        } else {
            container.classList.remove('active');
            if (bar) bar.style.width = '0%';
            if (textEl) textEl.textContent = '';
        }
    };

    window.handleError = function(error, context) {
        context = context || '';
        console.error('Error in ' + context + ':', error);
        showToast('error', context + ': ' + error.message);
    };

    window.App = {
        version: APP.version,
        name: APP.name,
        ThemeManager: window.ThemeManager,
        incrementFileCount: window.incrementFileCount
    };

    console.log(APP.name + ' v' + APP.version + ' ready!');
})();