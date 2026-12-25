/**
 * Rotate PDF - UI Controller with Live Preview
 */

const RotateToolController = (function() {
    'use strict';

    let currentFile = null;
    let totalPages = 0;
    let pageRotations = {}; // Degrees added to each page's own rotation: what the preview shows and what is saved
    let rotatedPdfBytes = null;
    let pdfDocument = null;
    let page = null;        // This visit's markup, detached once the user opens another tool
    let isRotating = false;
    let inputVersion = 0;   // Goes up when the file, the rotations or the settings change
    let previewObserver = null;

    function render() {
        var container = document.getElementById('toolContent');
        if (!container) return;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="rotateUploadArea">
                    <input type="file" id="rotateFileInput" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">Turn every page at once, or only the ones that are sideways.</p>
                </div>

                <div id="rotateInfo" class="file-info" style="display: none;">
                    <span id="rotateFileInfo"></span>
                </div>

                <div id="pageList" class="page-list"></div>

                <div class="settings-group">
                    <div class="field">
                        <label for="rotationAngle">Turn by</label>
                        <select id="rotationAngle">
                            <option value="90">90° right</option>
                            <option value="180">180°</option>
                            <option value="270">90° left</option>
                        </select>
                    </div>
                    <div class="field">
                        <label for="rotationScope">Pages</label>
                        <select id="rotationScope">
                            <option value="all">All pages</option>
                            <option value="specific">Some pages</option>
                        </select>
                    </div>
                </div>

                <div class="settings-group" id="specificPagesDiv" style="display: none;">
                    <div class="field">
                        <label for="rotatePages">Page numbers</label>
                        <input id="rotatePages" type="text" placeholder="1,3,5-8" autocomplete="off">
                        <p class="hint-text">Separate pages with commas. 5-8 means pages 5 to 8.</p>
                    </div>
                </div>

                <div class="settings-group">
                    <button type="button" class="btn btn-secondary" id="applyRotationBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">rotate_right</span> <span id="applyRotationText">Turn all pages</span></button>
                    <button type="button" class="btn btn-secondary" id="resetRotationBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Reset all pages</button>
                    <p class="hint-text">This turns the pages in the preview. The buttons under a page turn only that page.</p>
                </div>

                <button type="button" class="btn btn-primary" id="rotatePdfBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">save</span> Create rotated PDF</button>

                <div class="progress-container" role="status">
                    <div class="progress-bar"></div>
                    <div class="progress-text"></div>
                </div>

                <div id="rotateResult" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong>Your rotated PDF is ready</strong>
                            <p id="rotateInfoText"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="downloadRotateBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download rotated PDF</button>
                        <button type="button" class="btn btn-secondary" id="rotateAgainBtn"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Rotate another PDF</button>
                    </div>
                </div>
            </div>
        `;

        page = container.querySelector('.tool-page');
        isRotating = false;
        resetFile();
        attachEvents();
    }

    /** The rotated PDF no longer matches what is on screen */
    function clearResult() {
        inputVersion++;
        rotatedPdfBytes = null;
        document.getElementById('rotateResult').style.display = 'none';
    }

    function resetFile() {
        clearResult();
        if (previewObserver) previewObserver.disconnect();
        currentFile = null;
        pdfDocument = null;
        totalPages = 0;
        pageRotations = {};
        document.getElementById('pageList').innerHTML = '';
        document.getElementById('rotateInfo').style.display = 'none';
        updateButtons();
    }

    function updateButtons() {
        document.getElementById('rotatePdfBtn').disabled = isRotating || !pdfDocument;
        document.getElementById('applyRotationBtn').disabled = !pdfDocument;
        document.getElementById('resetRotationBtn').disabled = !pdfDocument;
    }

    function attachEvents() {
        var fileInput = document.getElementById('rotateFileInput');
        var uploadArea = document.getElementById('rotateUploadArea');
        var rotateBtn = document.getElementById('rotatePdfBtn');
        var scopeSelect = document.getElementById('rotationScope');
        var downloadBtn = document.getElementById('downloadRotateBtn');
        var rotateAgainBtn = document.getElementById('rotateAgainBtn');

        if (fileInput) {
            fileInput.addEventListener('change', function(e) {
                var file = this.files[0];
                this.value = ''; // So the same file can be picked again
                if (!file) return;
                if (Validators.isPDF(file)) {
                    handleFile(file);
                } else {
                    showToast('error', 'Please upload a valid PDF');
                }
            });
        }

        if (uploadArea) {
            uploadArea.addEventListener('dragover', function(e) {
                e.preventDefault();
                this.classList.add('dragover');
            });
            uploadArea.addEventListener('dragleave', function(e) {
                e.preventDefault();
                this.classList.remove('dragover');
            });
            uploadArea.addEventListener('drop', function(e) {
                e.preventDefault();
                this.classList.remove('dragover');
                var file = e.dataTransfer.files[0];
                if (file && Validators.isPDF(file)) {
                    handleFile(file);
                }
            });
        }

        if (scopeSelect) {
            scopeSelect.addEventListener('change', function() {
                document.getElementById('specificPagesDiv').style.display = 
                    this.value === 'specific' ? 'block' : 'none';
                document.getElementById('applyRotationText').textContent =
                    this.value === 'specific' ? 'Turn these pages' : 'Turn all pages';
            });
        }

        ['rotationAngle', 'rotationScope', 'rotatePages'].forEach(function(id) {
            document.getElementById(id).addEventListener('input', clearResult);
        });
        document.getElementById('applyRotationBtn').addEventListener('click', applyToPages);
        document.getElementById('resetRotationBtn').addEventListener('click', function() {
            for (var i = 1; i <= totalPages; i++) setPageRotation(i, 0);
        });

        if (rotateBtn) rotateBtn.addEventListener('click', rotatePDF);
        if (downloadBtn) downloadBtn.addEventListener('click', downloadRotated);
        if (rotateAgainBtn) {
            rotateAgainBtn.addEventListener('click', resetFile);
        }
    }

    async function handleFile(file) {
        var visit = page;
        resetFile();
        var version = inputVersion;

        try {
            // Load PDF for preview
            var arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
            var loadedPdf = await PdfLoader.openWithPdfJs(pdfjsLib.getDocument({ data: arrayBuffer }));
            // Another file was picked, or the tool was left, in the meantime
            if (!visit.isConnected || version !== inputVersion) return;
            currentFile = file;
            pdfDocument = loadedPdf;
            totalPages = pdfDocument.numPages;
            
            var infoDiv = document.getElementById('rotateInfo');
            var infoSpan = document.getElementById('rotateFileInfo');
            if (infoDiv && infoSpan) {
                infoDiv.style.display = 'block';
                infoSpan.textContent = file.name + ' (' + totalPages + ' page' + (totalPages === 1 ? '' : 's') + ', ' + FileHelpers.formatFileSize(file.size) + ')';
            }

            for (var i = 1; i <= totalPages; i++) {
                pageRotations[i] = 0;
            }
            
            renderPageList();
            updateButtons();
            
            showToast('success', 'PDF loaded');

        } catch (error) {
            if (!visit.isConnected || version !== inputVersion) return;
            console.error('Error reading PDF:', error);
            showToast('error', 'Failed to read PDF: ' + error.message);
        }
    }

    function renderPageList() {
        var list = document.getElementById('pageList');
        if (!list) return;

        var html = '<div class="panel-head"><h2>Preview</h2><span>The buttons turn one page</span></div><div class="page-grid">';
        
        for (var i = 1; i <= totalPages; i++) {
            html += `
                <div class="page-item" id="page-item-${i}" data-page="${i}">
                    <div class="page-preview-container">
                        <canvas id="page-canvas-${i}" class="page-canvas"></canvas>
                    </div>
                    <div class="page-info">
                        <div class="page-number">Page ${i}</div>
                        <div class="page-rotation" id="page-rotation-${i}">0°</div>
                    </div>
                    <div class="page-actions">
                        <button class="btn-icon rotate-btn" data-page="${i}" data-angle="90" title="Turn page ${i} right" aria-label="Turn page ${i} right"><span class="material-symbols-outlined" aria-hidden="true">rotate_right</span></button>
                        <button class="btn-icon rotate-btn" data-page="${i}" data-angle="-90" title="Turn page ${i} left" aria-label="Turn page ${i} left"><span class="material-symbols-outlined" aria-hidden="true">rotate_left</span></button>
                        <button class="btn-icon btn-reset" data-page="${i}" title="Reset page ${i}" aria-label="Reset page ${i}"><span class="material-symbols-outlined" aria-hidden="true">refresh</span></button>
                    </div>
                </div>
            `;
        }
        
        html += '</div>';
        list.innerHTML = html;

        // Render each page preview when it is about to scroll into view
        previewObserver = new IntersectionObserver(function(entries, observer) {
            entries.forEach(function(entry) {
                if (!entry.isIntersecting) return;
                observer.unobserve(entry.target);
                entry.target.dataset.seen = 'true';
                renderPagePreview(parseInt(entry.target.dataset.page));
            });
        }, { rootMargin: '400px' });
        list.querySelectorAll('.page-item').forEach(function(item) {
            previewObserver.observe(item);
        });

        // Attach rotation button events
        list.querySelectorAll('.rotate-btn').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var pageNum = parseInt(this.dataset.page);
                setPageRotation(pageNum, pageRotations[pageNum] + parseInt(this.dataset.angle));
            });
        });

        // Attach reset button events
        list.querySelectorAll('.btn-reset').forEach(function(btn) {
            btn.addEventListener('click', function() {
                setPageRotation(parseInt(this.dataset.page), 0);
            });
        });
    }

    function setPageRotation(pageNum, angle) {
        clearResult();
        pageRotations[pageNum] = (angle + 360) % 360;
        document.getElementById('page-rotation-' + pageNum).textContent = pageRotations[pageNum] + '°';
        if (document.getElementById('page-item-' + pageNum).dataset.seen) renderPagePreview(pageNum);
    }

    /** Turns the pages chosen in the settings, in the preview */
    function applyToPages() {
        var angle = parseInt(document.getElementById('rotationAngle').value);
        var pages = Object.keys(pageRotations).map(Number);

        if (document.getElementById('rotationScope').value === 'specific') {
            var result = Validators.validatePageRange(document.getElementById('rotatePages').value, totalPages);
            if (!result.valid || result.pages.length === 0 || !result.pages.every(Number.isInteger)) {
                showToast('error', result.error || 'Please specify pages to rotate, for example 1,3,5-8');
                return;
            }
            pages = result.pages;
        }

        pages.forEach(function(pageNum) {
            setPageRotation(pageNum, pageRotations[pageNum] + angle);
        });
        showToast('info', 'Turned ' + pages.length + ' page' + (pages.length !== 1 ? 's' : '') + ' by ' + angle + '° in the preview');
    }

    async function renderPagePreview(pageNum) {
        if (!pdfDocument) return;
        var target = document.getElementById('page-canvas-' + pageNum);
        
        try {
            var page = await pdfDocument.getPage(pageNum);
            // Drawn apart, because quick clicks start a new render before the last one ends
            var canvas = document.createElement('canvas');
            
            var addedRotation = pageRotations[pageNum] || 0;
            var currentAngle = page.rotate || 0;
            var finalAngle = (currentAngle + addedRotation) % 360;
            
            var ctx = canvas.getContext('2d', { willReadFrequently: true });
            var viewport = page.getViewport({ scale: 0.5, rotation: finalAngle });
            
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            
            var renderContext = {
                canvasContext: ctx,
                viewport: viewport
            };
            
            await page.render(renderContext).promise;
            page.cleanup();

            if (addedRotation !== pageRotations[pageNum]) return; // Turned again since
            target.width = canvas.width;
            target.height = canvas.height;
            target.getContext('2d').drawImage(canvas, 0, 0);
            
        } catch (error) {
            console.error('Error rendering page preview:', error);
        }
    }

    async function rotatePDF() {
        if (!currentFile) {
            showToast('warning', 'Please upload a PDF first');
            return;
        }

        var rotations = Object.assign({}, pageRotations);
        if (!Object.values(rotations).some(Boolean)) {
            showToast('warning', 'No page is turned yet. Turn all pages, or use the buttons under a page.');
            return;
        }

        var rotateBtn = document.getElementById('rotatePdfBtn');
        var visit = page;
        clearResult();
        var version = inputVersion;
        isRotating = true;
        updateButtons();
        var buttonHtml = rotateBtn.innerHTML;
        rotateBtn.textContent = 'Rotating...';

        try {
            // Load PDF
            var { PDFDocument, degrees } = window.PDFLib;
            var arrayBuffer = await FileHelpers.readAsArrayBuffer(currentFile);
            var pdf = await PdfLoader.load(arrayBuffer);
            var newPdf = await PDFDocument.create();
            
            var total = pdf.getPageCount();
            
            for (var i = 0; i < total; i++) {
                var [copiedPage] = await newPdf.copyPages(pdf, [i]);
                if (!visit.isConnected || version !== inputVersion) break;
                var currentAngle = copiedPage.getRotation().angle || 0;
                if (currentAngle % 90 !== 0) currentAngle = 0; // Invalid, viewers ignore it
                var finalAngle = (currentAngle + (rotations[i + 1] || 0) + 360) % 360;
                
                copiedPage.setRotation(degrees(finalAngle));
                newPdf.addPage(copiedPage);
                
                var progress = (i + 1) / total * 100;
                window.showProgress(true, progress, 'Processing page ' + (i + 1) + '/' + total);
            }

            var pdfBytes = await newPdf.save();
            if (!visit.isConnected) return;
            if (version !== inputVersion) {
                showToast('info', 'The file or rotation changed. Create the PDF again.');
                return;
            }
            rotatedPdfBytes = pdfBytes;

            document.getElementById('rotateResult').style.display = 'block';
            document.getElementById('rotateInfoText').textContent = 'Size: ' + FileHelpers.formatFileSize(pdfBytes.byteLength);

            showToast('success', 'PDF rotated successfully');

        } catch (error) {
            if (!visit.isConnected) return;
            console.error('Rotation error:', error);
            showToast('error', 'Rotation failed: ' + error.message);
        } finally {
            if (visit.isConnected) {
                window.showProgress(false);
                isRotating = false;
                updateButtons();
                rotateBtn.innerHTML = buttonHtml;
            }
        }
    }

    function downloadRotated() {
        if (!rotatedPdfBytes) {
            showToast('warning', 'Please rotate the PDF first');
            return;
        }

        var blob = new Blob([rotatedPdfBytes], { type: 'application/pdf' });
        DownloadHelpers.downloadBlob(blob, 'rotated.pdf');
        showToast('success', 'Rotated PDF downloaded');
    }

    return { render: render };
})();

window.RotateToolController = RotateToolController;