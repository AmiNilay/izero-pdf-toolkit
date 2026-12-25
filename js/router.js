/**
 * Router - Handles navigation between tools and pages
 */

const Router = (function() {
    'use strict';

    const routes = {
        'home': { title: 'Home', render: renderHome },

        // Core Tools
        'image-to-pdf': { title: 'Images → PDF', render: renderImageToPdf },
        'crop': { title: 'Crop Image', render: renderCropTool },
        'resize': { title: 'Resize Image', render: renderResizeTool },
        'photo-resizer': { title: 'Photo Resizer', render: renderPhotoResizer },
        'compress-image': { title: 'Compress Image', render: renderCompressTool }, // Added
        'rotate-image': { title: 'Rotate Image', render: renderRotateImageTool }, // Added
        'watermark': { title: 'Watermark Image', render: renderWatermarkTool },   // Added

        // PDF Manipulation
        'merge': { title: 'Merge PDF', render: renderMergeTool },
        'split': { title: 'Split PDF', render: renderSplitTool },
        'rotate': { title: 'Rotate PDF', render: renderRotateTool },
        'extract-pages': { title: 'Extract Pages', render: renderExtractPages },
        'extract': { title: 'Extract Images', render: renderExtractTool },
        'organize-pdf': { title: 'Organize PDF', render: renderOrganizePdf },

        // Compression & Security
        'compress': { title: 'Compress', render: renderCompressTool },
        'lock': { title: 'Lock PDF', render: renderLockTool },
        'sign-pdf': { title: 'Sign PDF', render: renderSignTool },
        'metadata-scrubber': { title: 'Scrub Metadata', render: renderMetadataScrubber },
        'redact-pdf': { title: 'Redact PDF', render: renderRedactTool },
        'remove-pages': { title: 'Remove Pages', render: renderRemovePagesTool },

        // Conversion & OCR
        'ocr-pdf': { title: 'Client-Side OCR', render: renderOcrTool },
        'pdf-to-jpg': { title: 'PDF to JPG', render: renderPdfToJpgTool },
        'image-converter': { title: 'Convert Images', render: renderImageConverter },
        'remove-bg': { title: 'Remove Background', render: renderBgRemovalTool },
        'pdf-to-docx': { title: 'PDF to Word (.docx)', render: renderPdfToDocxTool },

        // Print & Imposition
        'grayscale-pdf': { title: 'Grayscale PDF', render: renderGrayscaleTool },
        'flatten-pdf': { title: 'Flatten PDF Forms', render: renderFlattenTool },
        'nup-pdf': { title: 'N-Up Imposition', render: renderNupTool },
        'compare-pdf': { title: 'Compare PDF', render: renderCompareTool },
        'batch-folder': { title: 'Batch Folder', render: renderBatchTool },

        // Image Editor
        'image-editor': { title: 'Image Editor', render: renderImageEditor }
    };

    const pageRoutes = {
        'privacy': 'privacy.html',
        'open-source': 'open-source.html',
        'github': 'github.html',
        'license': 'license.html',
        'support': 'support.html'
    };

    const homeTitle = document.title;
    let currentRoute = 'home';
    let homeScroll = 0; // Where the visitor was on the home page, for the Back button

    // Own keys only, so names like "constructor" are not mistaken for routes
    function hasRoute(tool) {
        return Object.prototype.hasOwnProperty.call(routes, tool);
    }

    function getToolFromUrl() {
        var tool = new URLSearchParams(window.location.search).get('tool');
        return tool && hasRoute(tool) ? tool : 'home';
    }

    function init() {
        console.log('Router initializing...');

        // One listener for every link to a tool or a tool group, including the ones added later
        document.addEventListener('click', function(e) {
            var link = e.target.closest('a[data-tool], a[data-group]');
            // Leave "open in a new tab" clicks to the browser
            if (!link || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            if (link.dataset.group) {
                if (currentRoute !== 'home') navigate('home');
                showGroup(link.dataset.group, true);
            } else {
                navigate(link.dataset.tool);
            }
        });

        window.addEventListener('popstate', function(e) {
            var tool = getToolFromUrl();
            // No state means only the #hash changed: keep the open tool and its files
            if (!e.state && tool === currentRoute) return;
            navigate(tool, true);
            if (tool === 'home') window.scrollTo({ top: homeScroll, behavior: 'instant' });
        });

        var group = window.location.hash.slice(1);
        navigate(getToolFromUrl(), true);
        if (group && currentRoute === 'home') showGroup(group);

        console.log('Router initialized');
    }

    /** Scroll the home page to one of its tool groups */
    function showGroup(id, smooth) {
        var group = document.getElementById(id);
        if (group && group.matches('.group')) group.scrollIntoView({ behavior: smooth ? 'smooth' : 'instant' });
    }

    function navigate(tool, replaceState) {
        if (!hasRoute(tool)) {
            console.warn('Route "' + tool + '" not found, redirecting to home');
            tool = 'home';
        }

        // Reopening the current tool must not add a history entry
        var changed = tool !== currentRoute;
        replaceState = replaceState || !changed;
        if (changed && currentRoute === 'home') homeScroll = window.scrollY;
        currentRoute = tool;

        var pathname = window.location.pathname;
        var url = tool === 'home' ? pathname : pathname + '?tool=' + tool;
        try {
            if (replaceState) {
                history.replaceState({ tool: tool }, '', url);
            } else {
                history.pushState({ tool: tool }, '', url);
            }
        } catch (e) {
            console.warn('History API error:', e);
        }

        document.documentElement.classList.toggle('tool-open', tool !== 'home');
        document.getElementById('toolBand').hidden = tool === 'home';

        var route = routes[tool];
        if (route) {
            document.title = tool === 'home' ? homeTitle : route.title + ' | iZeroPDF';
            try {
                route.render();
                if (tool !== 'home') ToolShell.mount(tool);
            } catch (e) {
                console.error('Error rendering ' + tool + ':', e);
                showError('Failed to load ' + route.title + ': ' + e.message);
            }
        }

        window.scrollTo({ top: 0, behavior: 'instant' });

        // Tell keyboard and screen reader users that the page changed
        if (changed) {
            var heading = tool !== 'home' && document.querySelector('#toolContent h1');
            (heading || document.getElementById('appContainer')).focus({ preventScroll: true });
        }
        document.dispatchEvent(new CustomEvent('routechange', { detail: { tool: tool } }));

        console.log('Navigated to: ' + tool);
    }

    function getCurrentRoute() {
        return currentRoute;
    }

    function isFooterPage() {
        var path = window.location.pathname;
        return path.includes('privacy') ||
               path.includes('open-source') ||
               path.includes('github') ||
               path.includes('license') ||
               path.includes('support');
    }

    function showPage(pageId) {
        var homePage = document.getElementById('page-home');
        var toolContent = document.getElementById('toolContent');
        var pageContentContainer = document.getElementById('page-content-container');

        if (homePage) homePage.style.display = 'none';
        if (toolContent) toolContent.style.display = 'none';
        if (pageContentContainer) pageContentContainer.style.display = 'none';

        if (pageId === 'home') {
            if (homePage) homePage.style.display = 'block';
        } else if (pageId === 'tool') {
            if (toolContent) {
                toolContent.style.display = 'block';
                toolContent.style.visibility = 'visible';
                toolContent.style.opacity = '1';
            }
        } else if (pageId === 'page') {
            if (pageContentContainer) pageContentContainer.style.display = 'block';
        }
    }

    function showError(message) {
        var container = document.getElementById('toolContent');
        if (container) {
            container.innerHTML = `
                <div class="tool-error">
                    <span class="material-symbols-outlined">error</span>
                    <h1 tabindex="-1"></h1>
                    <p>Reload the page. If it still fails, check your connection: some tools load a part of themselves the first time they open.</p>
                    <button onclick="location.reload()" class="btn btn-primary">Reload</button>
                </div>
            `;
            container.querySelector('h1').textContent = message;
            showPage('tool');
        }
        console.error('Router Error:', message);
    }

    // ==================== RENDER FUNCTIONS ====================

    function renderHome() { showPage('home'); }
    function renderImageToPdf() { showPage('tool'); if (typeof ImageToPdfController !== 'undefined') ImageToPdfController.render(); else showError('Images to PDF tool not loaded'); }
    function renderCropTool() { showPage('tool'); if (typeof CropToolController !== 'undefined') CropToolController.render(); else showError('Crop tool not loaded'); }
    function renderResizeTool() { showPage('tool'); if (typeof ResizeToolController !== 'undefined') ResizeToolController.render(); else showError('Resize tool not loaded'); }
    function renderPhotoResizer() { showPage('tool'); if (typeof PhotoResizerToolController !== 'undefined') PhotoResizerToolController.render(); else showError('Photo Resizer tool not loaded'); }
    function renderCompressTool() { showPage('tool'); if (typeof CompressToolController !== 'undefined') CompressToolController.render(); else showError('Compress tool not loaded'); }
    
    // New Render Functions
    function renderRotateImageTool() { showPage('tool'); if (typeof RotateImageToolController !== 'undefined') RotateImageToolController.render(); else showError('Rotate Image tool not loaded'); }
    function renderWatermarkTool() { showPage('tool'); if (typeof WatermarkToolController !== 'undefined') WatermarkToolController.render(); else showError('Watermark tool not loaded'); }

    function renderMergeTool() { showPage('tool'); if (typeof MergeToolController !== 'undefined') MergeToolController.render(); else showError('Merge tool not loaded'); }
    function renderSplitTool() { showPage('tool'); if (typeof SplitToolController !== 'undefined') SplitToolController.render(); else showError('Split tool not loaded'); }
    // Split tool with "Extract Specific Pages" already chosen
    function renderExtractPages() {
        renderSplitTool();
        var method = document.getElementById('splitMethod');
        if (method) {
            method.value = 'pages';
            method.dispatchEvent(new Event('change'));
        }
    }
    function renderRotateTool() { showPage('tool'); if (typeof RotateToolController !== 'undefined') RotateToolController.render(); else showError('Rotate tool not loaded'); }
    function renderExtractTool() { showPage('tool'); if (typeof ExtractToolController !== 'undefined') ExtractToolController.render(); else showError('Extract Images tool not loaded'); }
    function renderOrganizePdf() { showPage('tool'); if (typeof OrganizePdfToolController !== 'undefined') OrganizePdfToolController.render(); else showError('Organize PDF tool not loaded'); }
    function renderLockTool() { showPage('tool'); if (typeof LockToolController !== 'undefined') LockToolController.render(); else showError('Lock tool not loaded'); }
    function renderSignTool() { showPage('tool'); if (typeof SignToolController !== 'undefined') SignToolController.render(); else showError('Sign PDF tool not loaded'); }
    function renderMetadataScrubber() { showPage('tool'); if (typeof MetadataToolController !== 'undefined') MetadataToolController.render(); else showError('Metadata Scrubber tool not loaded'); }
    function renderRedactTool() { showPage('tool'); if (typeof RedactToolController !== 'undefined') RedactToolController.render(); else showError('Redact PDF tool not loaded'); }
    function renderRemovePagesTool() { showPage('tool'); if (typeof RemovePagesToolController !== 'undefined') RemovePagesToolController.render(); else showError('Remove Pages tool not loaded'); }
    function renderOcrTool() { showPage('tool'); if (typeof OcrToolController !== 'undefined') OcrToolController.render(); else showError('OCR tool not loaded'); }
    function renderPdfToJpgTool() { showPage('tool'); if (typeof PdfToJpgController !== 'undefined') PdfToJpgController.render(); else showError('PDF to JPG tool not loaded'); }
    function renderImageConverter() { showPage('tool'); if (typeof ImageConverterToolController !== 'undefined') ImageConverterToolController.render(); else showError('Image Converter tool not loaded'); }
    function renderImageEditor() { showPage('tool'); if (typeof ImageEditorToolController !== 'undefined') ImageEditorToolController.render(); else showError('Image Editor tool not loaded'); }
    function renderBgRemovalTool() { showPage('tool'); if (typeof BgRemovalToolController !== 'undefined') BgRemovalToolController.render(); else showError('Remove Background tool not loaded'); }
    function renderPdfToDocxTool() { showPage('tool'); if (typeof window.renderPdfToDocxTool === 'function') window.renderPdfToDocxTool(); else showError('PDF to Word (.docx) tool not loaded'); }
    function renderGrayscaleTool() { showPage('tool'); if (typeof window.renderGrayscaleTool === 'function') window.renderGrayscaleTool(); else showError('Grayscale PDF tool not loaded'); }
    function renderFlattenTool() { showPage('tool'); if (typeof window.renderFlattenTool === 'function') window.renderFlattenTool(); else showError('Flatten PDF Forms tool not loaded'); }
    function renderNupTool() { showPage('tool'); if (typeof window.renderNupTool === 'function') window.renderNupTool(); else showError('N-Up Imposition tool not loaded'); }
    function renderCompareTool() { showPage('tool'); if (typeof window.renderCompareTool === 'function') window.renderCompareTool(); else showError('Compare PDF tool not loaded'); }
    function renderBatchTool() { showPage('tool'); if (typeof window.renderBatchTool === 'function') window.renderBatchTool(); else showError('Batch Folder tool not loaded'); }

    return {
        init: init,
        navigate: navigate,
        getCurrentRoute: getCurrentRoute,
        routes: routes,
        pageRoutes: pageRoutes,
        isFooterPage: isFooterPage
    };

})();

window.Router = Router;