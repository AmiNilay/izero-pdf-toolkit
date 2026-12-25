/**
 * Redact PDF - UI Controller
 * Interactive Click-and-Drag Blackout Redaction
 */

const RedactToolController = (function() {
    'use strict';

    const MIN_BOX_PX = 4; // Smaller drags (on screen) are treated as accidental

    let currentFile = null;
    let pdfDoc = null;
    let loadingTask = null;
    let renderTask = null;
    let currentPage = 1;
    let totalPages = 1;

    let boxesByPage = {};     // Page number -> [{ xRatio, yRatio, widthRatio, heightRatio }] of the displayed page
    let shownPage = null;     // Page whose picture is on the canvas, null while another one is loading
    let shownViewport = null;
    let drawing = null;       // { page, pointerId, startX, startY, endX, endY } in page ratios
    let isBurning = false;

    let sessionId = 0;        // Changes with every new file or reset, so late async results are dropped
    let renderId = 0;
    let leaveObserver = null;

    function render() {
        const container = document.getElementById('toolContent');
        if (!container) return;

        resetState();
        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="redactUploadArea">
                    <input type="file" id="redactFileInput" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">What you cover is taken out of the file, not just hidden.</p>
                </div>

                <div class="file-info" id="redactFileInfo" style="display: none;">
                    <span id="redactFileName"></span>
                </div>

                <div id="redactWorkspace" class="desk-part" style="display: none;">
                    <div class="panel-head">
                        <div class="pager">
                            <button type="button" class="btn btn-secondary" id="redactPrevPageBtn" aria-label="Previous page"><span class="material-symbols-outlined" aria-hidden="true">chevron_left</span></button>
                            <span id="redactPageIndicator" role="status">Page 1 / 1</span>
                            <button type="button" class="btn btn-secondary" id="redactNextPageBtn" aria-label="Next page"><span class="material-symbols-outlined" aria-hidden="true">chevron_right</span></button>
                        </div>
                        <span class="tag" id="redactCountBadge" role="status">0 boxes</span>
                    </div>
                    <p class="hint-text">Drag across anything private with your mouse, finger or pen. Boxes stay on their page while you move through the PDF.</p>

                    <div class="page-viewer">
                        <div id="redactViewportWrapper" class="page-stage">
                            <canvas id="redactBaseCanvas"></canvas>
                            <canvas id="redactDrawCanvas"></canvas>
                        </div>
                    </div>

                    <!-- Marked pages, each a button that opens the page. Below the viewer, so the page does not move while marking -->
                    <div id="redactPageSummary" class="pill-row" role="group" aria-label="Pages with redaction boxes" style="display: none;"></div>
                </div>

                <div class="settings-group stack">
                    <button type="button" class="btn btn-secondary" id="btnUndoRedact" disabled><span class="material-symbols-outlined" aria-hidden="true">undo</span> Undo on this page</button>
                    <button type="button" class="btn btn-secondary" id="btnClearRedact" disabled><span class="material-symbols-outlined" aria-hidden="true">delete</span> Clear this page</button>
                    <button type="button" class="btn btn-secondary" id="btnClearAllRedact" disabled><span class="material-symbols-outlined" aria-hidden="true">delete_sweep</span> Clear all pages</button>
                </div>

                <details data-slot="options" class="note more-note" id="redactNotice" open>
                    <summary>Before you redact</summary>
                    <p>Every marked page becomes an image: its text can no longer be selected or searched, and its links, comments and form fields stop working. Another page that shares content with a marked page may become an image too.</p>
                    <p>Bookmarks, document info (such as title and author), document attachments, document scripts and accessibility tags are removed from the whole output, and digital signatures stop being valid.</p>
                    <p>Only the areas you cover are removed. If the same details appear on another page, mark them there as well. Your original file is not changed.</p>
                </details>

                <div class="result-actions">
                    <button type="button" class="btn btn-primary main-action" id="btnBurnRedaction" disabled><span class="material-symbols-outlined" aria-hidden="true">ink_eraser</span> Redact and download</button>
                    <button type="button" class="btn btn-secondary" id="btnRedactReset"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Start over</button>
                </div>

                <div class="progress-container" id="redactProgress" role="status">
                    <div class="progress-bar" id="redactProgressBar"></div>
                    <div class="progress-text" id="redactProgressText">Removing what you covered...</div>
                </div>

                <div id="redactResultSection" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong>Your redacted PDF is ready</strong>
                            <p id="redactResultDetails"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="btnDownloadRedacted"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download redacted PDF</button>
                    </div>
                </div>
            </div>
        `;

        initEvents();
        initDrawingLayer();
        watchForLeaving(container);
    }

    /** Forgets the document, its boxes and any result, and makes work still in progress come to nothing */
    function resetState() {
        sessionId++;
        renderId++;
        if (renderTask) renderTask.cancel();
        if (loadingTask) loadingTask.destroy().catch(() => {});
        if (leaveObserver) leaveObserver.disconnect();
        currentFile = pdfDoc = loadingTask = renderTask = leaveObserver = null;
        currentPage = totalPages = 1;
        boxesByPage = {};
        shownPage = shownViewport = drawing = null;
        isBurning = false;
    }

    /** The router does not tell a tool that it is closed: it hides the container or another tool replaces the content */
    function watchForLeaving(container) {
        const toolPage = container.querySelector('.tool-page');
        leaveObserver = new MutationObserver(() => {
            const replaced = !container.contains(toolPage);
            if (!replaced && container.style.display !== 'none') return;
            resetState();
            if (!replaced) container.innerHTML = '';
        });
        leaveObserver.observe(container, { childList: true, attributes: true, attributeFilter: ['style'] });
    }

    function initEvents() {
        const fileInput = document.getElementById('redactFileInput');
        const uploadArea = document.getElementById('redactUploadArea');

        if (uploadArea && fileInput) {
            uploadArea.addEventListener('click', () => fileInput.click());
            uploadArea.addEventListener('dragover', (e) => {
                e.preventDefault();
                uploadArea.classList.add('dragover');
            });
            uploadArea.addEventListener('dragleave', () => {
                uploadArea.classList.remove('dragover');
            });
            uploadArea.addEventListener('drop', (e) => {
                e.preventDefault();
                uploadArea.classList.remove('dragover');
                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    loadPdf(e.dataTransfer.files[0]);
                }
            });
            fileInput.addEventListener('change', function() {
                if (this.files && this.files[0]) {
                    loadPdf(this.files[0]);
                }
            });
        }

        const onBoxesButton = (id, change) => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.onclick = () => {
                    if (isBurning) return;
                    drawing = null;
                    change();
                    boxesChanged();
                };
            }
        };
        onBoxesButton('btnUndoRedact', () => setPageBoxes(currentPage, pageBoxes(currentPage).slice(0, -1)));
        onBoxesButton('btnClearRedact', () => setPageBoxes(currentPage, []));
        onBoxesButton('btnClearAllRedact', () => { boxesByPage = {}; });

        const prevBtn = document.getElementById('redactPrevPageBtn');
        if (prevBtn) prevBtn.onclick = () => goToPage(currentPage - 1);
        const nextBtn = document.getElementById('redactNextPageBtn');
        if (nextBtn) nextBtn.onclick = () => goToPage(currentPage + 1);

        const burnBtn = document.getElementById('btnBurnRedaction');
        if (burnBtn) burnBtn.addEventListener('click', executeBurnRedaction);

        const resetBtn = document.getElementById('btnRedactReset');
        if (resetBtn) resetBtn.addEventListener('click', render);
    }

    async function loadPdf(file) {
        if (!file || !file.name.toLowerCase().endsWith('.pdf')) {
            if (typeof showToast === 'function') showToast('error', 'Please upload a valid PDF document.');
            return;
        }

        resetState();
        const session = sessionId;
        const container = document.getElementById('toolContent');
        if (container) watchForLeaving(container);

        const fileInfo = document.getElementById('redactFileInfo');
        const workspace = document.getElementById('redactWorkspace');
        const fileNameEl = document.getElementById('redactFileName');
        const fileInput = document.getElementById('redactFileInput');

        invalidateResult();
        document.getElementById('redactProgress').style.display = 'none';
        if (fileInput) fileInput.value = ''; // So the same file can be picked again
        fileInfo.style.display = 'none';
        if (workspace) workspace.style.display = 'none';
        updateBoxControls();
        if (fileNameEl) {
            fileNameEl.textContent = file.name + ' (' + FileHelpers.formatFileSize(file.size) + ')';
        }

        try {
            const buffer = await file.arrayBuffer();
            if (session !== sessionId) return;
            loadingTask = pdfjsLib.getDocument({ data: buffer });
            // Restricted files open here; the engine tells the user that the output loses the restrictions
            const doc = await PdfLoader.openWithPdfJs(loadingTask);
            if (session !== sessionId) return;

            currentFile = file;
            pdfDoc = doc;
            totalPages = doc.numPages;
            if (workspace) workspace.style.display = '';
            fileInfo.style.display = 'block';
            updateBoxControls();
            await goToPage(1);
        } catch (err) {
            if (session !== sessionId) return;
            console.error('Failed to load PDF for redaction:', err);
            resetState();
            if (container) watchForLeaving(container);
            if (workspace) workspace.style.display = 'none';
            if (typeof showToast === 'function') showToast('error', 'Failed to load PDF: ' + errorText(err), 8000);
        }
    }

    /** Not everything that is thrown is an Error with a message */
    function errorText(err) {
        if (typeof err === 'string' && err) return err;
        return (err && err.message) || 'Something unexpected went wrong with this file.';
    }

    function plural(count, word) {
        return count + ' ' + word + (count === 1 ? '' : (word === 'box' ? 'es' : 's'));
    }

    function pageBoxes(page) {
        return boxesByPage[page] || [];
    }

    function setPageBoxes(page, boxes) {
        if (boxes.length) boxesByPage[page] = boxes;
        else delete boxesByPage[page];
    }

    function markedPages() {
        return Object.keys(boxesByPage).map(Number).sort((a, b) => a - b);
    }

    function countBoxes() {
        return markedPages().reduce((sum, page) => sum + pageBoxes(page).length, 0);
    }

    async function goToPage(page) {
        if (!pdfDoc || page < 1 || page > totalPages) return;
        currentPage = page;
        drawing = null;
        updatePageControls();
        await renderCurrentPage();
    }

    async function renderCurrentPage() {
        const baseCanvas = document.getElementById('redactBaseCanvas');
        const drawCanvas = document.getElementById('redactDrawCanvas');
        const wrapper = document.getElementById('redactViewportWrapper');
        if (!pdfDoc || !baseCanvas || !drawCanvas || !wrapper) return;

        const id = ++renderId;
        const pageNumber = currentPage;
        if (renderTask) renderTask.cancel();
        // The old page stays visible, dimmed, but takes no boxes until the new one is on screen
        shownPage = null;
        wrapper.style.opacity = '0.4';

        try {
            const page = await pdfDoc.getPage(pageNumber);
            if (id !== renderId) return;

            const baseViewport = page.getViewport({ scale: 1.0 });
            const scale = Math.min(800 / baseViewport.width, 1.5);
            const viewport = page.getViewport({ scale: scale });

            // Rendered off screen, as two renders must never share a canvas
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            renderTask = page.render({
                canvasContext: canvas.getContext('2d'),
                viewport: viewport
            });
            await renderTask.promise;
            if (id !== renderId) return;

            baseCanvas.width = drawCanvas.width = canvas.width;
            baseCanvas.height = drawCanvas.height = canvas.height;
            baseCanvas.getContext('2d').drawImage(canvas, 0, 0);

            // Never wider than the screen. A finger on the page draws instead of scrolling,
            // so on touch screens the whole page has to fit
            const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
            wrapper.style.width = 'min(100%, ' + canvas.width + 'px' +
                (touch ? ', calc((70vh - 48px) * ' + (canvas.width / canvas.height).toFixed(5) + ')' : '') + ')';
            wrapper.style.opacity = '';

            shownViewport = viewport;
            shownPage = pageNumber;
            redrawBoxes();
        } catch (err) {
            if (id !== renderId) return; // Cancelled in favour of another page
            console.error('Failed to show page ' + pageNumber + ':', err);
            baseCanvas.width = drawCanvas.width = 0; // Do not leave another page's picture under this page number
            if (typeof showToast === 'function') showToast('error', 'Could not show page ' + pageNumber + ': ' + errorText(err), 8000);
        }
    }

    function initDrawingLayer() {
        const drawCanvas = document.getElementById('redactDrawCanvas');
        if (!drawCanvas) return;

        // Position as page ratios. The canvas may be scaled by CSS and is up to a pixel larger than the page
        const clamp = value => Math.min(1, Math.max(0, value));
        const getPos = e => {
            const rect = drawCanvas.getBoundingClientRect();
            return {
                x: clamp((e.clientX - rect.left) / rect.width * drawCanvas.width / shownViewport.width),
                y: clamp((e.clientY - rect.top) / rect.height * drawCanvas.height / shownViewport.height)
            };
        };
        const follow = e => {
            const p = getPos(e);
            drawing.endX = p.x;
            drawing.endY = p.y;
        };

        drawCanvas.onpointerdown = (e) => {
            if (drawing) {
                // A second finger means zooming, not drawing
                drawing = null;
                redrawBoxes();
                return;
            }
            if (!e.isPrimary || e.button !== 0 || isBurning || shownPage === null) return;
            e.preventDefault();
            const p = getPos(e);
            drawing = { page: shownPage, pointerId: e.pointerId, startX: p.x, startY: p.y, endX: p.x, endY: p.y };
            // Keeps the events coming when the pointer is released outside the canvas
            drawCanvas.setPointerCapture(e.pointerId);
        };

        drawCanvas.onpointermove = (e) => {
            if (!drawing || e.pointerId !== drawing.pointerId) return;
            follow(e);
            redrawBoxes();
        };

        drawCanvas.onpointerup = (e) => {
            if (!drawing || e.pointerId !== drawing.pointerId) return;
            follow(e);
            const rect = drawCanvas.getBoundingClientRect();
            const page = drawing.page;
            const box = drawnBox();
            drawing = null;

            if (box.widthRatio * rect.width > MIN_BOX_PX && box.heightRatio * rect.height > MIN_BOX_PX) {
                setPageBoxes(page, pageBoxes(page).concat(box));
                boxesChanged();
            } else {
                redrawBoxes();
            }
        };

        drawCanvas.onpointercancel = drawCanvas.onlostpointercapture = (e) => {
            if (!drawing || e.pointerId !== drawing.pointerId) return;
            drawing = null;
            redrawBoxes();
        };
    }

    function drawnBox() {
        return {
            xRatio: Math.min(drawing.startX, drawing.endX),
            yRatio: Math.min(drawing.startY, drawing.endY),
            widthRatio: Math.abs(drawing.endX - drawing.startX),
            heightRatio: Math.abs(drawing.endY - drawing.startY)
        };
    }

    /** Shows the boxes of the page on the canvas, plus the one being drawn */
    function redrawBoxes() {
        const drawCanvas = document.getElementById('redactDrawCanvas');
        if (!drawCanvas || shownPage === null) return;

        const ctx = drawCanvas.getContext('2d');
        const toPixels = box => [
            box.xRatio * shownViewport.width, box.yRatio * shownViewport.height,
            box.widthRatio * shownViewport.width, box.heightRatio * shownViewport.height
        ];
        ctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);

        ctx.fillStyle = '#000000';
        for (const box of pageBoxes(shownPage)) {
            ctx.fillRect(...toPixels(box));
        }

        if (drawing) {
            const pixels = toPixels(drawnBox());
            ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
            ctx.fillRect(...pixels);
            ctx.strokeStyle = getComputedStyle(drawCanvas).getPropertyValue('--pri').trim();
            ctx.lineWidth = 2;
            ctx.strokeRect(...pixels);
        }
    }

    function boxesChanged() {
        invalidateResult();
        updateBoxControls();
        redrawBoxes();
    }

    /** A result made from other boxes or another file must not stay downloadable */
    function invalidateResult() {
        const resultSection = document.getElementById('redactResultSection');
        const downloadBtn = document.getElementById('btnDownloadRedacted');
        if (resultSection) resultSection.style.display = 'none';
        if (downloadBtn) downloadBtn.onclick = null;
    }

    function updateBoxControls() {
        const pages = markedPages();
        const badge = document.getElementById('redactCountBadge');
        const summary = document.getElementById('redactPageSummary');
        const setDisabled = (id, disabled) => {
            const btn = document.getElementById(id);
            if (btn) btn.disabled = disabled;
        };

        if (badge) {
            badge.textContent = plural(countBoxes(), 'box') + (pages.length ? ' on ' + plural(pages.length, 'page') : '');
        }
        if (summary) {
            summary.textContent = '';
            summary.style.display = pages.length ? '' : 'none';
            for (const page of pages) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'btn btn-sm btn-secondary';
                btn.textContent = 'Page ' + page + ': ' + plural(pageBoxes(page).length, 'box');
                btn.onclick = () => goToPage(page);
                summary.appendChild(btn);
            }
        }
        setDisabled('btnUndoRedact', isBurning || !pageBoxes(currentPage).length);
        setDisabled('btnClearRedact', isBurning || !pageBoxes(currentPage).length);
        setDisabled('btnClearAllRedact', isBurning || !pages.length);
        setDisabled('btnBurnRedaction', isBurning || !currentFile);
    }

    function updatePageControls() {
        const ind = document.getElementById('redactPageIndicator');
        const prev = document.getElementById('redactPrevPageBtn');
        const next = document.getElementById('redactNextPageBtn');

        if (ind) ind.textContent = 'Page ' + currentPage + ' / ' + totalPages;
        if (prev) prev.disabled = currentPage <= 1;
        if (next) next.disabled = currentPage >= totalPages;
        updateBoxControls();
    }

    /** Pages without a box that the engine made an image too, because they share content with a marked page */
    async function findAlsoFlattened(source, output, marked) {
        if (marked.length === totalPages) return [];
        const flatPages = async bytes => {
            const pdf = await PdfLoader.load(bytes, { notify: false, updateMetadata: false });
            const lookup = (dict, key) => dict instanceof PDFLib.PDFDict ? dict.lookup(PDFLib.PDFName.of(key)) : undefined;
            return pdf.getPages()
                .map((page, index) => lookup(lookup(lookup(page.node, 'Resources'), 'XObject'), 'Redacted') ? index + 1 : 0)
                .filter(page => page && !marked.includes(page));
        };
        try {
            const flat = await flatPages(output);
            if (!flat.length) return flat;
            // Pages from an earlier redaction look the same, but were images already
            const before = await flatPages(source);
            return flat.filter(page => !before.includes(page));
        } catch (err) {
            console.warn('Could not check for other flattened pages:', err);
            return []; // Only extra information, the redaction itself is done
        }
    }

    async function executeBurnRedaction() {
        if (isBurning) return;
        const pages = markedPages();
        if (!currentFile || pages.length === 0) {
            if (typeof showToast === 'function') showToast('info', 'Please draw at least one redaction box first.');
            return;
        }

        const session = sessionId;
        const file = currentFile;
        const progress = document.getElementById('redactProgress');
        const progressBar = document.getElementById('redactProgressBar');

        invalidateResult();
        drawing = null;
        isBurning = true; // Boxes are locked until the result is there, so both always match
        updateBoxControls();
        redrawBoxes();
        if (progress) progress.style.display = 'block';
        if (progressBar) progressBar.style.width = '35%';

        try {
            const buffer = await file.arrayBuffer();
            if (session !== sessionId) return;
            if (progressBar) progressBar.style.width = '70%';

            const redactedBytes = await RedactEngine.redactPages(buffer, boxesByPage);
            const alsoFlattened = await findAlsoFlattened(buffer, redactedBytes, pages);
            if (session !== sessionId) return;
            if (progressBar) progressBar.style.width = '100%';

            const blob = new Blob([redactedBytes], { type: 'application/pdf' });
            const outName = file.name.replace(/\.[^/.]+$/, '') + '-redacted.pdf';

            const resultSection = document.getElementById('redactResultSection');
            const downloadBtn = document.getElementById('btnDownloadRedacted');
            const detailsEl = document.getElementById('redactResultDetails');

            if (detailsEl) {
                detailsEl.textContent = 'Removed what was under ' + plural(countBoxes(), 'box') + ' on ' + plural(pages.length, 'page') + ': ' +
                    pages.map(page => 'page ' + page + ' (' + plural(pageBoxes(page).length, 'box') + ')').join(', ') +
                    (alsoFlattened.length ? '. Also turned into an image, because of content shared with a marked page: ' +
                        alsoFlattened.map(page => 'page ' + page).join(', ') : '') +
                    '. File size: ' + FileHelpers.formatFileSize(blob.size) + '. Check the file before you share it.';
            }
            if (resultSection) resultSection.style.display = 'block';

            if (downloadBtn) {
                downloadBtn.onclick = () => saveAs(blob, outName);
            }

            saveAs(blob, outName);
            if (typeof incrementFileCount === 'function') incrementFileCount();
            if (typeof showToast === 'function') showToast('success', 'Redacted PDF saved');

        } catch (err) {
            if (session !== sessionId) return;
            console.error('Redaction burn failed:', err);
            if (typeof showToast === 'function') showToast('error', 'Redaction error: ' + errorText(err), 8000);
        } finally {
            if (session === sessionId) {
                isBurning = false;
                updateBoxControls();
                setTimeout(() => {
                    if (progress && !isBurning) progress.style.display = 'none';
                }, 500);
            }
        }
    }

    return {
        render: render
    };
})();
