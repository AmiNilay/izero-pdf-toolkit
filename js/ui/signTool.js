/**
 * Sign PDF - UI Controller
 * Interactive Signature Creation, Positioning, and Stamping
 * Swiss Minimalist Design System Compliant
 */

const SignToolController = (function() {
    'use strict';

    // Smallest longest side of a signature, and one keyboard step, in pixels on screen
    const MIN_SIZE_PX = 24;
    const KEY_STEP_PX = 4;
    const PAD_HEIGHT = 150;
    const PEN_WIDTH = 3;
    const TYPE_FONT = '"Brush Script MT", "Caveat", "Segoe Script", cursive, sans-serif';

    let currentFile = null;
    let pdfDoc = null;
    let loadingTask = null;
    let renderTask = null;
    let currentPage = 1;
    let totalPages = 1;
    let shownPage = null;      // Page whose picture is on the canvas, null while another one is loading
    let shownViewport = null;

    let signature = null;      // The one chosen last: { data, format, width, height, src }
    let uploadedSignature = null;
    // Never changed in place, so undo can keep older versions:
    // { id, image, pageNumber, xRatio, yRatio, widthRatio, heightRatio }, ratios of the displayed page
    let placements = [];
    let undoStack = [];
    let selectedId = null;
    let nextId = 1;
    let drag = null;           // { id, pointerId, resize, startX, startY, from, saved }
    let isStamping = false;

    let strokes = [];          // Drawn signature: arrays of points in pad pixels
    let activeStroke = null;   // { pointerId, points }
    let padWidth = 0;          // Width of the pad when the drawing was started

    let sessionId = 0;         // Changes with every new file or reset, so late async results are dropped
    let renderId = 0;
    let uploadId = 0;
    let leaveObserver = null;
    let padObserver = null;

    function render() {
        const container = document.getElementById('toolContent');
        if (!container) return;

        resetState();
        container.innerHTML = `
            <div class="tool-page">
                <div class="tool-header">
                    <h2>✍️ Sign PDF</h2>
                    <p>Draw, type or upload your signature and place it anywhere on your PDF. This adds a picture of your signature, not a certificate-based digital signature</p>
                </div>

                <div class="upload-area" id="signUploadArea">
                    <input type="file" style="display: none;" id="signFileInput" accept=".pdf,application/pdf">
                    <div class="upload-icon material-symbols-outlined">draw</div>
                    <div class="upload-text">Drop your PDF here or click to browse</div>
                    <div class="upload-hint">Upload a PDF document to sign</div>
                </div>

                <div id="signWorkspace" style="display: none;">
                    <div class="file-info" id="signFileInfo">
                        <span id="signFileName"></span>
                    </div>

                    <!-- Step 1: Signature Creation -->
                    <div class="settings-group" style="flex-direction: column; align-items: stretch;">
                        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid var(--dp-color-ink); padding-bottom: 12px; margin-bottom: 16px; flex-wrap: wrap; gap: 10px;">
                            <strong style="text-transform: uppercase; letter-spacing: 0.08em; font-size: 14px;">1. Create Signature</strong>
                            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                                <button type="button" class="btn btn-sm btn-primary" id="sigTabDraw" aria-pressed="true">Draw</button>
                                <button type="button" class="btn btn-sm btn-secondary" id="sigTabType" aria-pressed="false">Type</button>
                                <button type="button" class="btn btn-sm btn-secondary" id="sigTabUpload" aria-pressed="false">Upload Image</button>
                            </div>
                        </div>

                        <!-- Panel: Draw -->
                        <div id="sigPanelDraw" style="display: flex; flex-direction: column; gap: 12px;">
                            <canvas id="sigPadCanvas" aria-label="Draw your signature here" style="background: #ffffff; border: 2px solid var(--dp-color-ink); cursor: crosshair; touch-action: none; width: 100%; max-width: 500px; height: ${PAD_HEIGHT}px; display: block;"></canvas>
                            <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                                <button type="button" class="btn btn-sm btn-secondary" id="sigClearBtn">
                                    <span class="material-symbols-outlined">refresh</span> Clear
                                </button>
                                <button type="button" class="btn btn-sm btn-primary" id="sigUseDrawnBtn">
                                    <span class="material-symbols-outlined">check</span> Use This Signature
                                </button>
                            </div>
                        </div>

                        <!-- Panel: Type -->
                        <div id="sigPanelType" style="display: none; flex-direction: column; gap: 12px;">
                            <input type="text" id="sigTextInput" class="text-input" aria-label="Your name" placeholder="Type your full name..." style="width: 100%; max-width: 400px;">
                            <canvas id="sigTypeCanvas" width="1500" height="360" style="background: #ffffff; border: 2px solid var(--dp-color-ink); width: 100%; max-width: 500px; height: auto; display: block;"></canvas>
                            <div>
                                <button type="button" class="btn btn-sm btn-primary" id="sigUseTypedBtn">
                                    <span class="material-symbols-outlined">check</span> Use This Signature
                                </button>
                            </div>
                        </div>

                        <!-- Panel: Upload -->
                        <div id="sigPanelUpload" style="display: none; flex-direction: column; gap: 12px;">
                            <input type="file" style="display: none;" id="sigImageUploadInput" accept="image/png,image/jpeg,image/webp">
                            <div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
                                <button type="button" class="btn btn-sm btn-secondary" id="sigChooseImageBtn">
                                    <span class="material-symbols-outlined">image</span> Choose Image
                                </button>
                                <span style="font-size: 13px; opacity: 0.8;">PNG, JPEG or WebP. A transparent background is kept.</span>
                            </div>
                            <div id="sigUploadPreviewContainer" style="display: none;">
                                <img id="sigUploadedImg" alt="Your signature image" style="max-width: 250px; max-height: 100px; border: 2px solid var(--dp-color-ink); background: #ffffff; padding: 4px; display: block;">
                            </div>
                            <div>
                                <button type="button" class="btn btn-sm btn-primary" id="sigUseUploadedBtn" disabled>
                                    <span class="material-symbols-outlined">check</span> Use This Signature
                                </button>
                            </div>
                        </div>

                        <div id="sigConfirmedNotice" style="display: none; margin-top: 10px; padding: 10px 14px; background: var(--dp-color-surface); border: 2px solid var(--dp-color-accent); font-weight: 700; font-size: 13px; text-transform: uppercase;">
                            <span class="material-symbols-outlined" style="vertical-align: middle; color: var(--dp-color-accent); margin-right: 6px;">check_circle</span>
                            Signature added! Now position it on the document below.
                        </div>
                    </div>

                    <!-- Step 2: Placement on Document -->
                    <div class="settings-group" style="flex-direction: column; align-items: stretch;">
                        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid var(--dp-color-ink); padding-bottom: 12px; margin-bottom: 16px; flex-wrap: wrap; gap: 10px;">
                            <strong style="text-transform: uppercase; letter-spacing: 0.08em; font-size: 14px;">2. Position on Document</strong>
                            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                                <button type="button" class="btn btn-sm btn-secondary" id="sigPrevPageBtn" aria-label="Previous page">
                                    <span class="material-symbols-outlined">arrow_back</span>
                                </button>
                                <span id="sigPageIndicator" style="font-family: monospace; font-size: 13px; font-weight: 700;">Page 1 / 1</span>
                                <button type="button" class="btn btn-sm btn-secondary" id="sigNextPageBtn" aria-label="Next page">
                                    <span class="material-symbols-outlined">arrow_forward</span>
                                </button>
                                <button type="button" class="btn btn-sm btn-secondary" id="sigPlaceAgainBtn" disabled>
                                    <span class="material-symbols-outlined">add</span> Add to This Page
                                </button>
                                <button type="button" class="btn btn-sm btn-secondary" id="sigUndoBtn" disabled>
                                    <span class="material-symbols-outlined">undo</span> Undo
                                </button>
                                <button type="button" class="btn btn-sm btn-secondary" id="sigRemoveBtn" disabled>
                                    <span class="material-symbols-outlined">delete</span> Remove
                                </button>
                            </div>
                        </div>

                        <p style="font-size: 13px; opacity: 0.8; margin-bottom: 14px;">
                            Drag a signature to move it and drag its corner to resize it. You can add as many as you need, on any page.
                        </p>

                        <!-- PDF Page Viewport with Overlay Container -->
                        <div id="sigPageScroller" style="overflow: auto; max-height: 70vh; background: var(--dp-color-surface); border: 2px solid var(--dp-color-ink); padding: 20px; display: flex; justify-content: center;">
                            <div id="pdfViewportWrapper" style="position: relative; flex-shrink: 0; align-self: flex-start; background: #ffffff; box-shadow: 0 4px 16px rgba(0,0,0,0.15);">
                                <canvas id="pdfRenderCanvas" style="display: block; width: 100%; height: auto;"></canvas>

                                <!-- Exactly the page area. Holds a draggable box per signature, see rebuildBoxes -->
                                <div id="sigOverlayLayer" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none;"></div>
                            </div>
                        </div>

                        <!-- Signed pages, each a button that opens the page -->
                        <div id="sigPageSummary" role="group" aria-label="Pages with signatures" style="display: none; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 14px;"></div>
                    </div>

                    <!-- Step 3: Finish & Download -->
                    <div style="margin-top: 24px; display: flex; gap: 16px; flex-wrap: wrap;">
                        <button type="button" class="btn btn-primary btn-lg" id="stampAndDownloadBtn" disabled>
                            <span class="material-symbols-outlined">download</span> Stamp & Download Signed PDF
                        </button>
                        <button type="button" class="btn btn-secondary btn-lg" id="sigResetBtn">
                            <span class="material-symbols-outlined">refresh</span> Reset
                        </button>
                    </div>

                    <div class="progress-container" id="sigProgress">
                        <div class="progress-bar" id="sigProgressBar"></div>
                        <div class="progress-text" id="sigProgressText">Stamping signature...</div>
                    </div>

                    <div id="sigResultSection" class="result-section" style="display: none;">
                        <div class="result-card success">
                            <span class="material-symbols-outlined">check_circle</span>
                            <div>
                                <strong>Document Successfully Signed!</strong>
                                <p id="sigResultDetails">Signature embedded onto page.</p>
                            </div>
                        </div>
                        <div class="result-actions">
                            <button type="button" class="btn btn-primary btn-lg" id="downloadSignedPdfBtn">
                                <span class="material-symbols-outlined">download</span> Download Signed PDF
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        initEvents();
        watchForLeaving(container);
    }

    /** Forgets the document, all signatures and any result, and makes work still in progress come to nothing */
    function resetState() {
        sessionId++;
        renderId++;
        uploadId++;
        if (renderTask) renderTask.cancel();
        if (loadingTask) loadingTask.destroy().catch(() => {});
        if (leaveObserver) leaveObserver.disconnect();
        if (padObserver) padObserver.disconnect();
        currentFile = pdfDoc = loadingTask = renderTask = leaveObserver = padObserver = null;
        currentPage = totalPages = 1;
        shownPage = shownViewport = null;
        signature = uploadedSignature = null;
        placements = [];
        undoStack = [];
        selectedId = drag = null;
        isStamping = false;
        strokes = [];
        activeStroke = null;
        padWidth = 0;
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
        const fileInput = document.getElementById('signFileInput');
        const uploadArea = document.getElementById('signUploadArea');

        uploadArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            uploadArea.style.borderStyle = 'solid';
        });
        uploadArea.addEventListener('dragleave', () => {
            uploadArea.style.borderStyle = 'dashed';
        });
        uploadArea.addEventListener('drop', (e) => {
            e.preventDefault();
            uploadArea.style.borderStyle = 'dashed';
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                loadPdf(e.dataTransfer.files[0]);
            }
        });
        fileInput.addEventListener('change', function() {
            const file = this.files && this.files[0];
            this.value = ''; // So the same file can be picked again
            if (file) loadPdf(file);
        });

        initTabs();
        initDrawingPad();
        initTypePad();
        initUploadPad();

        document.getElementById('sigPrevPageBtn').onclick = () => goToPage(currentPage - 1);
        document.getElementById('sigNextPageBtn').onclick = () => goToPage(currentPage + 1);
        document.getElementById('sigPlaceAgainBtn').onclick = placeSignature;
        document.getElementById('sigUndoBtn').onclick = undo;
        document.getElementById('sigRemoveBtn').onclick = () => removePlacement(selectedId);
        document.getElementById('stampAndDownloadBtn').addEventListener('click', stampAndDownload);
        document.getElementById('sigResetBtn').addEventListener('click', render);
    }

    function plural(count, word) {
        return count + ' ' + word + (count === 1 ? '' : 's');
    }

    // ==========================================
    // PDF Loading & Rendering
    // ==========================================
    async function loadPdf(file) {
        if (!Validators.isPDF(file)) {
            showToast('error', 'Please upload a valid PDF file.');
            return;
        }

        const session = ++sessionId;
        const uploadArea = document.getElementById('signUploadArea');
        if (loadingTask) loadingTask.destroy().catch(() => {});

        try {
            const arrayBuffer = await file.arrayBuffer();
            if (session !== sessionId) return;
            loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
            const doc = await PdfLoader.openWithPdfJs(loadingTask);
            if (session !== sessionId) return;

            currentFile = file;
            pdfDoc = doc;
            totalPages = doc.numPages;
            uploadArea.style.display = 'none';
            document.getElementById('signWorkspace').style.display = 'block';
            document.getElementById('signFileName').textContent =
                'Document: ' + file.name + ' (' + FileHelpers.formatFileSize(file.size) + ')';
            updateControls();
            await goToPage(1);
        } catch (err) {
            if (session !== sessionId) return;
            console.error('Failed to load PDF for signing:', err);
            showToast('error', 'Error reading PDF: ' + err.message);
        }
    }

    async function goToPage(page) {
        if (!pdfDoc || page < 1 || page > totalPages) return;
        currentPage = page;
        selectedId = null;
        updateControls();
        await renderCurrentPage();
    }

    async function renderCurrentPage() {
        const canvas = document.getElementById('pdfRenderCanvas');
        const wrapper = document.getElementById('pdfViewportWrapper');
        const layer = document.getElementById('sigOverlayLayer');
        const id = ++renderId;
        const pageNumber = currentPage;
        if (renderTask) renderTask.cancel();
        // The old page stays visible, dimmed, but takes no signatures until the new one is on screen
        shownPage = null;
        wrapper.style.opacity = '0.4';
        rebuildBoxes();

        try {
            const page = await pdfDoc.getPage(pageNumber);
            if (id !== renderId) return;

            // Shown up to 750px wide, with enough pixels to be sharp on high density screens
            const base = page.getViewport({ scale: 1.0 });
            const cssWidth = Math.round(Math.min(750, base.width * 1.5));
            const density = Math.min(2, Math.max(1, window.devicePixelRatio || 1),
                Math.sqrt(16000000 * base.width / base.height) / cssWidth);
            const viewport = page.getViewport({ scale: Math.max(1, Math.round(cssWidth * density)) / base.width });

            // Rendered off screen, as two renders must never share a canvas
            const buffer = document.createElement('canvas');
            buffer.width = Math.round(viewport.width);
            buffer.height = Math.ceil(viewport.height);
            renderTask = page.render({
                canvasContext: buffer.getContext('2d'),
                viewport: viewport
            });
            await renderTask.promise;
            if (id !== renderId) return;

            canvas.width = buffer.width;
            canvas.height = buffer.height;
            canvas.getContext('2d').drawImage(buffer, 0, 0);
            wrapper.style.width = 'min(100%, ' + cssWidth + 'px)';
            wrapper.style.opacity = '';
            // The canvas is up to a pixel higher than the page
            layer.style.height = (viewport.height / canvas.height * 100) + '%';

            shownViewport = viewport;
            shownPage = pageNumber;
            rebuildBoxes();
            updateControls();
        } catch (err) {
            if (id !== renderId) return; // Cancelled in favour of another page
            console.error('Failed to show page ' + pageNumber + ':', err);
            canvas.width = canvas.height = 0; // Do not leave another page's picture under this page number
            showToast('error', 'Could not show page ' + pageNumber + ': ' + err.message);
        }
    }

    // ==========================================
    // Signature Pad Modes (Draw / Type / Upload)
    // ==========================================
    function initTabs() {
        const tabs = ['Draw', 'Type', 'Upload'];
        tabs.forEach(name => {
            document.getElementById('sigTab' + name).onclick = () => {
                tabs.forEach(other => {
                    const active = other === name;
                    const tab = document.getElementById('sigTab' + other);
                    tab.className = 'btn btn-sm ' + (active ? 'btn-primary' : 'btn-secondary');
                    tab.setAttribute('aria-pressed', active);
                    document.getElementById('sigPanel' + other).style.display = active ? 'flex' : 'none';
                });
            };
        });
    }

    function initDrawingPad() {
        const canvas = document.getElementById('sigPadCanvas');
        const scale = () => padWidth ? Math.min(1, canvas.clientWidth / padWidth) : 1;

        function redraw() {
            if (!canvas.clientWidth) return; // Hidden
            const density = Math.max(2, window.devicePixelRatio || 1);
            canvas.width = Math.round(canvas.clientWidth * density);
            canvas.height = Math.round(canvas.clientHeight * density);
            const ctx = canvas.getContext('2d');
            ctx.scale(density * scale(), density * scale());
            drawStrokes(ctx);
        }

        function addPoints(e) {
            const rect = canvas.getBoundingClientRect();
            const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
            (events.length ? events : [e]).forEach(point => activeStroke.points.push({
                x: (point.clientX - rect.left - canvas.clientLeft) / scale(),
                y: (point.clientY - rect.top - canvas.clientTop) / scale()
            }));
            redraw();
        }

        canvas.onpointerdown = (e) => {
            if (activeStroke || !e.isPrimary || e.button !== 0) return;
            e.preventDefault();
            if (!strokes.length) padWidth = canvas.clientWidth;
            activeStroke = { pointerId: e.pointerId, points: [] };
            strokes.push(activeStroke.points);
            // Keeps the events coming when the pointer leaves the pad
            canvas.setPointerCapture(e.pointerId);
            addPoints(e);
        };
        canvas.onpointermove = (e) => {
            if (activeStroke && e.pointerId === activeStroke.pointerId) addPoints(e);
        };
        canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
            if (activeStroke && e.pointerId === activeStroke.pointerId) activeStroke = null;
        };

        // The pad gets its size when it is shown, and a new one when a phone is turned
        padObserver = new ResizeObserver(redraw);
        padObserver.observe(canvas);

        document.getElementById('sigClearBtn').onclick = () => {
            strokes = [];
            activeStroke = null;
            redraw();
        };
        document.getElementById('sigUseDrawnBtn').onclick = () => {
            if (strokes.length === 0) {
                showToast('info', 'Please draw a signature first.');
                return;
            }
            useCanvas(drawnSignature());
        };
    }

    function drawStrokes(ctx) {
        ctx.strokeStyle = ctx.fillStyle = '#000000';
        ctx.lineWidth = PEN_WIDTH;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const points of strokes) {
            const last = points[points.length - 1];
            ctx.beginPath();
            if (points.every(p => p.x === last.x && p.y === last.y)) {
                ctx.arc(last.x, last.y, PEN_WIDTH / 2, 0, Math.PI * 2);
                ctx.fill();
                continue;
            }
            ctx.moveTo(points[0].x, points[0].y);
            for (let i = 1; i < points.length - 1; i++) {
                ctx.quadraticCurveTo(points[i].x, points[i].y,
                    (points[i].x + points[i + 1].x) / 2, (points[i].y + points[i + 1].y) / 2);
            }
            ctx.lineTo(last.x, last.y);
            ctx.stroke();
        }
    }

    /** The drawing without the empty space around it, redrawn large enough to print sharply */
    function drawnSignature() {
        const xs = strokes.flat().map(p => p.x);
        const ys = strokes.flat().map(p => p.y);
        const left = xs.reduce((a, b) => Math.min(a, b)) - PEN_WIDTH;
        const top = ys.reduce((a, b) => Math.min(a, b)) - PEN_WIDTH;
        const width = xs.reduce((a, b) => Math.max(a, b)) + PEN_WIDTH - left;
        const height = ys.reduce((a, b) => Math.max(a, b)) + PEN_WIDTH - top;

        const scale = Math.min(8, 1600 / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(width * scale);
        canvas.height = Math.ceil(height * scale);
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        ctx.translate(-left, -top);
        drawStrokes(ctx);
        return canvas;
    }

    function initTypePad() {
        const input = document.getElementById('sigTextInput');
        const canvas = document.getElementById('sigTypeCanvas');

        input.addEventListener('input', () => {
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const text = input.value.trim();
            if (!text) return;
            const typed = typedSignature(text);
            const scale = Math.min(1, (canvas.width - 40) / typed.width, (canvas.height - 40) / typed.height);
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(typed, 20, (canvas.height - typed.height * scale) / 2, typed.width * scale, typed.height * scale);
        });

        document.getElementById('sigUseTypedBtn').onclick = () => {
            const text = input.value.trim();
            if (!text) {
                showToast('info', 'Please type a name.');
                return;
            }
            useCanvas(typedSignature(text));
        };
    }

    /** The whole text, however long, without the empty space around it */
    function typedSignature(text) {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const setFont = size => { ctx.font = 'italic bold ' + size + 'px ' + TYPE_FONT; };
        const measure = () => {
            const m = ctx.measureText(text);
            return {
                left: m.actualBoundingBoxLeft, top: m.actualBoundingBoxAscent,
                width: Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight),
                height: Math.max(1, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent)
            };
        };

        let size = 200;
        setFont(size);
        size *= Math.min(1, 2000 / measure().width);
        setFont(size);
        const box = measure();
        const margin = Math.ceil(size * 0.08); // Slanted letters can reach a little outside the measured box
        canvas.width = Math.ceil(box.width) + margin * 2;
        canvas.height = Math.ceil(box.height) + margin * 2;
        setFont(size); // Resizing the canvas resets it
        ctx.fillStyle = '#000000';
        ctx.fillText(text, box.left + margin, box.top + margin);
        return canvas;
    }

    function initUploadPad() {
        const fileInput = document.getElementById('sigImageUploadInput');
        const previewImg = document.getElementById('sigUploadedImg');
        const container = document.getElementById('sigUploadPreviewContainer');
        const useBtn = document.getElementById('sigUseUploadedBtn');

        document.getElementById('sigChooseImageBtn').onclick = () => fileInput.click();

        fileInput.addEventListener('change', async function() {
            const file = this.files && this.files[0];
            this.value = ''; // So the same file can be picked again
            if (!file) return;

            const id = ++uploadId;
            uploadedSignature = null;
            useBtn.disabled = true;
            container.style.display = 'none';
            try {
                const image = await toSignature(file);
                if (id !== uploadId) return;
                uploadedSignature = image;
                previewImg.src = image.src;
                container.style.display = 'block';
                useBtn.disabled = false;
            } catch (err) {
                if (id !== uploadId) return;
                console.error('Failed to read signature image:', err);
                showToast('error', err.message);
            }
        });

        useBtn.onclick = () => {
            if (uploadedSignature) setSignature(uploadedSignature);
        };
    }

    /** The exact picture that goes into the PDF, plus a src to show it on screen */
    async function toSignature(image) {
        const ready = await SignEngine.prepareImage(image);
        const blob = new Blob([ready.data], { type: ready.format === 'JPEG' ? 'image/jpeg' : 'image/png' });
        ready.src = await FileHelpers.readAsDataURL(blob);
        return ready;
    }

    async function useCanvas(canvas) {
        const session = sessionId;
        try {
            const image = await toSignature(await FileHelpers.canvasToBlob(canvas));
            if (session === sessionId) setSignature(image);
        } catch (err) {
            if (session !== sessionId) return;
            console.error('Failed to create signature:', err);
            showToast('error', 'Could not create the signature: ' + err.message);
        }
    }

    function setSignature(image) {
        if (isStamping) return;
        signature = image;
        document.getElementById('sigConfirmedNotice').style.display = 'block';
        updateControls();
        if (placeSignature()) document.getElementById('sigPageScroller').scrollIntoView({ block: 'center' });
    }

    // ==========================================
    // Signatures on the Pages
    // ==========================================
    /** Adds the chosen signature in the middle of what is visible of the page */
    function placeSignature() {
        if (!signature || isStamping) return false;
        if (shownPage === null) {
            showToast('info', 'The page is still loading. Then choose "Add to This Page".');
            return false;
        }

        const { width: pageWidth, height: pageHeight } = shownViewport;
        const scale = Math.min(pageWidth * 0.3 / signature.width, pageHeight * 0.12 / signature.height);
        const widthRatio = signature.width * scale / pageWidth;
        const heightRatio = signature.height * scale / pageHeight;

        const layer = document.getElementById('sigOverlayLayer').getBoundingClientRect();
        const view = document.getElementById('sigPageScroller').getBoundingClientRect();
        const middle = (start, size, viewStart, viewEnd) =>
            ((Math.max(start, viewStart) + Math.min(start + size, viewEnd)) / 2 - start) / size;
        let x = middle(layer.left, layer.width, view.left, view.right) - widthRatio / 2;
        let y = middle(layer.top, layer.height, view.top, view.bottom) - heightRatio / 2;
        // Not exactly on top of another one
        while (placements.some(p => p.pageNumber === shownPage &&
            Math.abs(p.xRatio - x) < 0.01 && Math.abs(p.yRatio - y) < 0.01) && x < 0.9 && y < 0.9) {
            x += 0.03;
            y += 0.03;
        }

        const placement = {
            id: nextId++, image: signature, pageNumber: shownPage,
            xRatio: clamp(x, 0, 1 - widthRatio), yRatio: clamp(y, 0, 1 - heightRatio),
            widthRatio: widthRatio, heightRatio: heightRatio
        };
        rememberForUndo();
        placements = placements.concat(placement);
        selectedId = placement.id;
        placementsChanged();
        return true;
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function rememberForUndo() {
        undoStack.push(placements);
    }

    function removePlacement(id) {
        if (isStamping || !placements.some(p => p.id === id)) return;
        rememberForUndo();
        placements = placements.filter(p => p.id !== id);
        selectedId = null;
        placementsChanged();
    }

    async function undo() {
        if (isStamping || !undoStack.length) return;
        const before = placements;
        placements = undoStack.pop();
        selectedId = null;
        // Show the page on which something changed
        const changed = placements.find(p => !before.includes(p)) || before.find(p => !placements.includes(p));
        placementsChanged();
        if (changed && changed.pageNumber !== currentPage) await goToPage(changed.pageNumber);
    }

    function movePlacement(from, dx, dy) {
        const { width, height } = document.getElementById('sigOverlayLayer').getBoundingClientRect();
        updatePlacement({
            ...from,
            xRatio: clamp(from.xRatio + dx / width, 0, 1 - from.widthRatio),
            yRatio: clamp(from.yRatio + dy / height, 0, 1 - from.heightRatio)
        });
    }

    /** Both sides change by the same factor, so the signature is never distorted */
    function resizePlacement(from, dx, dy) {
        const layer = document.getElementById('sigOverlayLayer').getBoundingClientRect();
        const width = from.widthRatio * layer.width;
        const height = from.heightRatio * layer.height;
        const wanted = 1 + (dx * width + dy * height) / (width * width + height * height);
        const largest = Math.min((1 - from.xRatio) / from.widthRatio, (1 - from.yRatio) / from.heightRatio);
        const smallest = Math.min(largest, MIN_SIZE_PX / Math.max(width, height));
        const factor = clamp(wanted, smallest, largest);
        updatePlacement({
            ...from,
            widthRatio: from.widthRatio * factor,
            heightRatio: from.heightRatio * factor
        });
    }

    function updatePlacement(changed) {
        placements = placements.map(p => p.id === changed.id ? changed : p);
        invalidateResult();
        updateBoxes();
        updateControls();
    }

    function placementsChanged() {
        invalidateResult();
        rebuildBoxes();
        updateControls();
    }

    /** Creates a box for each signature of the shown page */
    function rebuildBoxes() {
        const layer = document.getElementById('sigOverlayLayer');
        layer.textContent = '';
        drag = null;
        placements.filter(p => p.pageNumber === shownPage).forEach((placement, index) => {
            const box = document.createElement('div');
            box.className = 'sig-overlay-box';
            box.dataset.id = placement.id;
            box.tabIndex = 0;
            box.setAttribute('role', 'group');
            box.setAttribute('aria-label', 'Signature ' + (index + 1) + ' on page ' + placement.pageNumber +
                '. Arrow keys move it, plus and minus resize it, Delete removes it.');
            // The frame is an outline, so the picture fills exactly the box that is exported
            box.style.cssText = 'position: absolute; cursor: move; user-select: none; -webkit-user-select: none; touch-action: none; pointer-events: auto;';
            box.innerHTML = `
                <img alt="" draggable="false" style="width: 100%; height: 100%; max-width: none; pointer-events: none; display: block;">
                <div class="sig-overlay-frame" style="position: absolute; inset: -2px; pointer-events: none;"></div>
                <button type="button" class="sig-remove-handle" aria-label="Remove this signature" title="Remove" style="position: absolute; width: 32px; height: 32px; right: -26px; top: -26px; padding: 4px; background: none; border: 0; cursor: pointer; touch-action: none;">
                    <span style="display: block; width: 24px; height: 24px; line-height: 22px; font-size: 18px; font-weight: 700; text-align: center; background: var(--dp-color-accent); color: #ffffff; border: 1px solid #ffffff;">&times;</span>
                </button>
                <div class="sig-resize-handle" style="position: absolute; width: 32px; height: 32px; right: -26px; bottom: -26px; padding: 8px; cursor: se-resize; touch-action: none;">
                    <div style="width: 16px; height: 16px; background: var(--dp-color-accent); border: 1px solid #ffffff;"></div>
                </div>
            `;
            box.querySelector('img').src = placement.image.src;
            initBoxInteraction(box, placement.id);
            layer.appendChild(box);
        });
        updateBoxes();
    }

    /** Position and selection of the existing boxes, without replacing the one being dragged */
    function updateBoxes() {
        document.querySelectorAll('#sigOverlayLayer .sig-overlay-box').forEach(box => {
            const placement = placements.find(p => p.id === Number(box.dataset.id));
            if (!placement) return;
            const selected = placement.id === selectedId;
            box.style.left = placement.xRatio * 100 + '%';
            box.style.top = placement.yRatio * 100 + '%';
            box.style.width = placement.widthRatio * 100 + '%';
            box.style.height = placement.heightRatio * 100 + '%';
            box.style.zIndex = selected ? 1 : 0;
            box.querySelector('.sig-overlay-frame').style.border =
                selected ? '2px dashed var(--dp-color-accent)' : '1px dashed rgba(0, 0, 0, 0.4)';
            box.querySelector('.sig-remove-handle').style.display = selected ? 'block' : 'none';
            box.querySelector('.sig-resize-handle').style.display = selected ? 'block' : 'none';
        });
    }

    function select(id) {
        if (selectedId === id) return;
        selectedId = id;
        updateBoxes();
        updateControls();
    }

    function initBoxInteraction(box, id) {
        const removeBtn = box.querySelector('.sig-remove-handle');
        const placement = () => placements.find(p => p.id === id);

        removeBtn.onclick = () => removePlacement(id);
        box.onfocus = () => select(id);

        box.onpointerdown = (e) => {
            if (drag || isStamping || !e.isPrimary || e.button !== 0 || removeBtn.contains(e.target)) return;
            e.preventDefault();
            box.focus({ preventScroll: true });
            select(id);
            drag = {
                id: id, pointerId: e.pointerId, resize: !!e.target.closest('.sig-resize-handle'),
                startX: e.clientX, startY: e.clientY, from: placement(), saved: false
            };
            box.setPointerCapture(e.pointerId);
        };
        box.onpointermove = (e) => {
            if (!drag || drag.id !== id || e.pointerId !== drag.pointerId) return;
            const dx = e.clientX - drag.startX;
            const dy = e.clientY - drag.startY;
            if (!drag.saved) {
                if (!dx && !dy) return;
                rememberForUndo(); // The whole drag is one step
                drag.saved = true;
            }
            (drag.resize ? resizePlacement : movePlacement)(drag.from, dx, dy);
        };
        box.onpointerup = box.onpointercancel = box.onlostpointercapture = (e) => {
            if (drag && e.pointerId === drag.pointerId) drag = null;
        };

        box.onkeydown = (e) => {
            if (e.target !== box || isStamping || drag || e.ctrlKey || e.metaKey || e.altKey) return;
            const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
            const sizes = { '+': 1, '=': 1, '-': -1 };
            const step = e.shiftKey && moves[e.key] ? 1 : KEY_STEP_PX; // Shift for small steps
            if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault();
                removePlacement(id);
            } else if (moves[e.key] || sizes[e.key]) {
                e.preventDefault();
                const from = placement();
                if (!e.repeat) rememberForUndo(); // Holding a key down is one step
                if (moves[e.key]) movePlacement(from, moves[e.key][0] * step, moves[e.key][1] * step);
                else resizePlacement(from, sizes[e.key] * step, 0);
            }
        };
    }

    /** A result made from other signatures must not stay downloadable */
    function invalidateResult() {
        document.getElementById('sigResultSection').style.display = 'none';
        document.getElementById('downloadSignedPdfBtn').onclick = null;
    }

    function signedPages() {
        return Array.from(new Set(placements.map(p => p.pageNumber))).sort((a, b) => a - b);
    }

    function updateControls() {
        const pages = signedPages();
        const summary = document.getElementById('sigPageSummary');
        const setDisabled = (id, disabled) => { document.getElementById(id).disabled = disabled; };

        document.getElementById('sigPageIndicator').textContent = 'Page ' + currentPage + ' / ' + totalPages;
        setDisabled('sigPrevPageBtn', currentPage <= 1);
        setDisabled('sigNextPageBtn', currentPage >= totalPages);
        setDisabled('sigPlaceAgainBtn', isStamping || !signature);
        setDisabled('sigUndoBtn', isStamping || !undoStack.length);
        setDisabled('sigRemoveBtn', isStamping || selectedId === null);
        setDisabled('stampAndDownloadBtn', isStamping || !placements.length);

        summary.textContent = '';
        summary.style.display = pages.length ? 'flex' : 'none';
        for (const page of pages) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-sm btn-outline';
            btn.textContent = 'Page ' + page + ': ' +
                plural(placements.filter(p => p.pageNumber === page).length, 'signature');
            btn.onclick = () => goToPage(page);
            summary.appendChild(btn);
        }
    }

    // ==========================================
    // Stamping & Downloading
    // ==========================================
    async function stampAndDownload() {
        if (isStamping || !currentFile || !placements.length) return;

        const session = sessionId;
        const file = currentFile;
        const progress = document.getElementById('sigProgress');
        const progressBar = document.getElementById('sigProgressBar');

        invalidateResult();
        drag = null;
        isStamping = true; // Signatures are locked until the result is there, so both always match
        updateControls();
        progress.style.display = 'block';
        progressBar.style.width = '40%';

        try {
            const arrayBuffer = await file.arrayBuffer();
            if (session !== sessionId) return;
            progressBar.style.width = '75%';

            const signedPdfBytes = await SignEngine.signPages(arrayBuffer, placements);
            if (session !== sessionId) return;
            progressBar.style.width = '100%';

            const blob = new Blob([signedPdfBytes], { type: 'application/pdf' });
            const outName = file.name.replace(/\.[^/.]+$/, '') + '-signed.pdf';
            const pages = signedPages();

            document.getElementById('sigResultDetails').textContent =
                plural(placements.length, 'signature') + ' placed on page' + (pages.length === 1 ? ' ' : 's ') +
                pages.join(', ') + ' (' + FileHelpers.formatFileSize(blob.size) + ').';
            document.getElementById('sigResultSection').style.display = 'block';
            document.getElementById('downloadSignedPdfBtn').onclick = () => saveAs(blob, outName);

            // Trigger immediate download
            saveAs(blob, outName);

            if (typeof incrementFileCount === 'function') incrementFileCount();
            showToast('success', 'Document signed and downloaded!');

        } catch (err) {
            if (session !== sessionId) return;
            console.error('Failed to stamp signature:', err);
            showToast('error', 'Signing failed: ' + err.message);
        } finally {
            if (session === sessionId) {
                isStamping = false;
                updateControls();
                setTimeout(() => {
                    if (!isStamping) progress.style.display = 'none';
                }, 500);
            }
        }
    }

    return {
        render: render
    };
})();
