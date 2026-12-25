/**
 * Organize PDF - UI Controller with Live Preview
 */

const OrganizePdfToolController = (function() {
    'use strict';

    var currentFile = null;
    var totalPages = 0;
    var pageOrder = [];
    var dragIndex = null;
    var pdfDocument = null;
    var pageThumbnails = []; // One canvas per original page
    var organizedPdf = null;
    var page = null;         // This visit's markup, detached once the user opens another tool
    var isOrganizing = false;
    var inputVersion = 0;    // Goes up when the file or the page order changes

    function render() {
        var container = document.getElementById('toolContent');
        if (!container) return;

        container.innerHTML = `
            <div class="tool-page">
                <div class="tool-header">
                    <h2>📋 Organize PDF</h2>
                    <p>Reorder, delete, or duplicate pages in your PDF</p>
                </div>

                <div class="upload-area" id="organizeUploadArea">
                    <input type="file" style="display: none;" id="organizeFileInput" accept=".pdf,application/pdf">
                    <div class="upload-icon material-symbols-outlined">upload_file</div>
                    <div class="upload-text">Drop a PDF here or click to browse</div>
                    <div class="upload-hint">Organize your PDF pages</div>
                </div>

                <div id="organizeFileInfo" class="file-info" style="display: none;">
                    <span id="organizeFileDetails"></span>
                </div>

                <div class="settings-group">
                    <label>
                        <span class="material-symbols-outlined">reorder</span>
                        Page Order:
                        <span class="hint-text">Drag pages or use the arrows to reorder, click × to delete</span>
                    </label>
                </div>

                <div id="pageOrganizer" class="page-organizer"></div>

                <div class="settings-group">
                    <button class="btn btn-secondary" id="organizeDuplicateBtn">
                        <span class="material-symbols-outlined">content_copy</span> Duplicate Last
                    </button>
                    <button class="btn btn-secondary" id="organizeReverseBtn">
                        <span class="material-symbols-outlined">swap_vert</span> Reverse All
                    </button>
                    <button class="btn btn-secondary" id="organizeResetBtn">
                        <span class="material-symbols-outlined">refresh</span> Reset Order
                    </button>
                </div>

                <button class="btn btn-primary btn-lg" id="organizeApplyBtn" disabled>
                    <span class="material-symbols-outlined">save</span> Apply Changes
                </button>

                <div class="progress-container">
                    <div class="progress-bar"></div>
                    <div class="progress-text"></div>
                </div>

                <div id="organizeResult" class="result-section" style="display: none;">
                    <div class="result-card success">
                        <span class="material-symbols-outlined">check_circle</span>
                        <div>
                            <strong>PDF Organized Successfully!</strong>
                            <p id="organizeInfo"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button class="btn btn-success" id="organizeDownloadBtn">
                            <span class="material-symbols-outlined">download</span> Download Organized PDF
                        </button>
                        <button class="btn btn-secondary" id="organizeAgainBtn">
                            <span class="material-symbols-outlined">refresh</span> Organize Another PDF
                        </button>
                    </div>
                </div>
            </div>
        `;

        page = container.querySelector('.tool-page');
        isOrganizing = false;
        resetFile();
        attachEvents();
    }

    /** The organized PDF no longer matches what is on screen */
    function clearResult() {
        inputVersion++;
        organizedPdf = null;
        document.getElementById('organizeResult').style.display = 'none';
    }

    function resetFile() {
        clearResult();
        currentFile = null;
        pdfDocument = null;
        totalPages = 0;
        pageOrder = [];
        pageThumbnails = [];
        dragIndex = null;
        document.getElementById('pageOrganizer').innerHTML = '';
        document.getElementById('organizeFileInfo').style.display = 'none';
        updateButtons();
    }

    function updateButtons() {
        document.getElementById('organizeApplyBtn').disabled = isOrganizing || !pdfDocument;
        ['organizeDuplicateBtn', 'organizeReverseBtn', 'organizeResetBtn'].forEach(function(id) {
            document.getElementById(id).disabled = !pdfDocument;
        });
    }

    function attachEvents() {
        var fileInput = document.getElementById('organizeFileInput');
        var uploadArea = document.getElementById('organizeUploadArea');
        var applyBtn = document.getElementById('organizeApplyBtn');
        var duplicateBtn = document.getElementById('organizeDuplicateBtn');
        var reverseBtn = document.getElementById('organizeReverseBtn');
        var resetBtn = document.getElementById('organizeResetBtn');
        var organizeAgainBtn = document.getElementById('organizeAgainBtn');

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

        if (applyBtn) applyBtn.addEventListener('click', applyChanges);
        if (duplicateBtn) duplicateBtn.addEventListener('click', duplicateSelected);
        if (reverseBtn) reverseBtn.addEventListener('click', reversePages);
        if (resetBtn) resetBtn.addEventListener('click', resetOrder);
        if (organizeAgainBtn) {
            organizeAgainBtn.addEventListener('click', resetFile);
        }

        var downloadBtn = document.getElementById('organizeDownloadBtn');
        if (downloadBtn) downloadBtn.addEventListener('click', downloadOrganized);
    }

    async function handleFile(file) {
        var visit = page;
        resetFile();
        var version = inputVersion;
        try {
            // Load PDF document
            var arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
            var loadedPdf = await PdfLoader.openWithPdfJs(pdfjsLib.getDocument({ data: arrayBuffer }));
            // Another file was picked, or the tool was left, in the meantime
            if (!visit.isConnected || version !== inputVersion) return;
            currentFile = file;
            pdfDocument = loadedPdf;
            totalPages = pdfDocument.numPages;
            
            for (var i = 0; i < totalPages; i++) {
                pageOrder.push(i);
            }

            var infoDiv = document.getElementById('organizeFileInfo');
            var details = document.getElementById('organizeFileDetails');
            if (infoDiv && details) {
                infoDiv.style.display = 'block';
                details.textContent = ' ' + file.name + ' (' + totalPages + ' pages, ' + FileHelpers.formatFileSize(file.size) + ')';
            }

            updateButtons();
            renderOrganizer();
            showToast('success', 'Loaded PDF with ' + totalPages + ' pages');
        } catch (error) {
            if (!visit.isConnected || version !== inputVersion) return;
            console.error('Error reading PDF:', error);
            showToast('error', 'Failed to read PDF: ' + error.message);
        }
    }

    /** Call after every change of pageOrder */
    async function renderOrganizer() {
        var container = document.getElementById('pageOrganizer');
        if (!container) return;

        clearResult();
        var version = inputVersion;

        var html = '<div class="organizer-grid">';
        for (var i = 0; i < pageOrder.length; i++) {
            var pageNum = pageOrder[i] + 1;
            html += `
                <div class="organizer-item" data-index="${i}" data-page="${pageOrder[i]}" role="group" aria-label="Position ${i + 1}: page ${pageNum}">
                    <div class="organizer-preview">
                        <canvas id="organizer-canvas-${i}" class="page-canvas" style="max-width: 100%;"></canvas>
                        <div class="organizer-overlay">
                            <span class="organizer-number">${pageNum}</span>
                        </div>
                    </div>
                    <div class="organizer-actions">
                        <button class="organizer-move" data-index="${i}" data-step="-1" title="Move earlier" aria-label="Move page ${pageNum} earlier" ${i === 0 ? 'disabled' : ''}>
                            <span class="material-symbols-outlined">arrow_back</span>
                        </button>
                        <span class="organizer-handle material-symbols-outlined" style="touch-action: none;" aria-hidden="true">drag_handle</span>
                        <button class="organizer-move" data-index="${i}" data-step="1" title="Move later" aria-label="Move page ${pageNum} later" ${i === pageOrder.length - 1 ? 'disabled' : ''}>
                            <span class="material-symbols-outlined">arrow_forward</span>
                        </button>
                        <button class="organizer-delete" data-index="${i}" title="Delete page" aria-label="Delete page ${pageNum}">
                            <span class="material-symbols-outlined">close</span>
                        </button>
                    </div>
                </div>
            `;
        }
        html += '</div>';
        container.innerHTML = html;

        // Attach delete events
        container.querySelectorAll('.organizer-delete').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var index = parseInt(this.dataset.index);
                deletePage(index);
            });
        });

        // Attach move events
        container.querySelectorAll('.organizer-move').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var index = parseInt(this.dataset.index);
                var step = parseInt(this.dataset.step);
                movePage(index, index + step);

                // Stay on the moved page, so it can be moved again right away
                var buttons = container.querySelectorAll('.organizer-move[data-index="' + (index + step) + '"]');
                var button = buttons[step < 0 ? 0 : 1];
                (button.disabled ? buttons[step < 0 ? 1 : 0] : button).focus();
            });
        });

        // Browsers have no drag events for touch: drag by the handle instead
        container.querySelectorAll('.organizer-handle').forEach(function(handle) {
            handle.addEventListener('pointerup', function(e) {
                if (e.pointerType === 'mouse') return;
                var under = document.elementFromPoint(e.clientX, e.clientY);
                var target = under && under.closest('.organizer-item');
                if (target) movePage(parseInt(this.closest('.organizer-item').dataset.index), parseInt(target.dataset.index));
            });
        });

        // Attach drag events
        container.querySelectorAll('.organizer-item').forEach(function(item) {
            item.draggable = true;
            item.addEventListener('dragstart', dragStart);
            item.addEventListener('dragenter', dragEnter);
            item.addEventListener('dragover', dragOver);
            item.addEventListener('drop', drop);
            item.addEventListener('dragend', dragEnd);
        });

        // Render page thumbnails
        for (var i = 0; i < pageOrder.length; i++) {
            await renderPageThumbnail(i, pageOrder[i]);
            if (version !== inputVersion || !container.isConnected) return;
        }
    }

    async function renderPageThumbnail(index, pageNum) {
        if (!pdfDocument) return;
        
        try {
            var target = document.getElementById('organizer-canvas-' + index);
            if (!target) return;

            if (pageThumbnails[pageNum]) {
                drawThumbnail(target, pageThumbnails[pageNum]);
                return;
            }
            
            var thumbnails = pageThumbnails;
            var page = await pdfDocument.getPage(pageNum + 1);
            var canvas = document.createElement('canvas');
            var ctx = canvas.getContext('2d');
            
            // Render at smaller scale for thumbnail
            var viewport = page.getViewport({ scale: 0.3 });
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            
            var renderContext = {
                canvasContext: ctx,
                viewport: viewport
            };
            
            await page.render(renderContext).promise;
            page.cleanup();

            thumbnails[pageNum] = canvas;
            drawThumbnail(target, canvas);
            
        } catch (error) {
            console.error('Error rendering thumbnail:', error);
        }
    }

    function drawThumbnail(target, source) {
        target.width = source.width;
        target.height = source.height;
        target.getContext('2d').drawImage(source, 0, 0);
    }

    function movePage(from, to) {
        if (from === to) return;
        pageOrder.splice(to, 0, pageOrder.splice(from, 1)[0]);
        renderOrganizer(); // No message: on a phone, one per move would cover the pages
    }

    function deletePage(index) {
        if (pageOrder.length <= 1) {
            showToast('warning', 'Cannot delete the last page');
            return;
        }
        pageOrder.splice(index, 1);
        renderOrganizer();
        showToast('info', 'Page deleted. Click "Apply Changes" to save.');
    }

    function dragStart(e) {
        dragIndex = parseInt(this.dataset.index);
        this.style.opacity = '0.5';
        e.dataTransfer.effectAllowed = 'move';
    }

    function dragEnter(e) {
        e.preventDefault();
        this.style.borderColor = 'var(--md-sys-color-primary, #2563eb)';
    }

    function dragOver(e) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    }

    function drop(e) {
        e.preventDefault();
        var targetIndex = parseInt(this.dataset.index);
        if (dragIndex !== null) movePage(dragIndex, targetIndex);
        this.style.borderColor = '';
        dragIndex = null;
    }

    function dragEnd(e) {
        dragIndex = null;
        this.style.opacity = '1';
        document.querySelectorAll('.organizer-item').forEach(function(el) {
            el.style.borderColor = '';
        });
    }

    function duplicateSelected() {
        if (pageOrder.length === 0) return;
        var last = pageOrder[pageOrder.length - 1];
        pageOrder.push(last);
        renderOrganizer();
        showToast('info', 'Page duplicated. Click "Apply Changes" to save.');
    }

    function reversePages() {
        pageOrder.reverse();
        renderOrganizer();
        showToast('info', 'Pages reversed. Click "Apply Changes" to save.');
    }

    function resetOrder() {
        pageOrder = [];
        for (var i = 0; i < totalPages; i++) {
            pageOrder.push(i);
        }
        renderOrganizer();
        showToast('info', 'Order reset to original');
    }

    async function applyChanges() {
        if (!currentFile) {
            showToast('warning', 'Please upload a PDF first');
            return;
        }

        if (pageOrder.length === 0) {
            showToast('error', 'Cannot create a PDF with 0 pages. Please keep at least one page.');
            return;
        }

        var applyBtn = document.getElementById('organizeApplyBtn');
        var visit = page;
        clearResult();
        var version = inputVersion;
        var file = currentFile;
        var order = pageOrder.slice();
        var originalPages = totalPages;
        isOrganizing = true;
        updateButtons();
        applyBtn.textContent = 'Processing...';

        try {
            var { PDFDocument } = window.PDFLib;
            var arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
            var pdf = await PdfLoader.load(arrayBuffer);
            var newPdf = await PDFDocument.create();

            for (var i = 0; i < order.length; i++) {
                var [copiedPage] = await newPdf.copyPages(pdf, [order[i]]);
                if (!visit.isConnected || version !== inputVersion) break;
                newPdf.addPage(copiedPage);
                
                var progress = (i + 1) / order.length * 100;
                window.showProgress(true, progress, 'Processing page ' + (i + 1) + '/' + order.length);
            }

            var pdfBytes = await newPdf.save();
            if (!visit.isConnected) return;
            if (version !== inputVersion) {
                showToast('info', 'The file or page order changed. Apply the changes again.');
                return;
            }
            var blob = new Blob([pdfBytes], { type: 'application/pdf' });
            var filename = FileHelpers.getFileNameWithoutExtension(file.name) + '_organized.pdf';

            organizedPdf = {
                blob: blob,
                filename: filename
            };

            document.getElementById('organizeResult').style.display = 'block';
            document.getElementById('organizeInfo').textContent = 
                'Organized ' + order.length + ' pages (original: ' + originalPages + ' pages)';

            showToast('success', 'PDF organized successfully!');

        } catch (error) {
            if (!visit.isConnected) return;
            console.error('Organization error:', error);
            showToast('error', 'Failed to organize PDF: ' + error.message);
        } finally {
            if (visit.isConnected) {
                window.showProgress(false);
                isOrganizing = false;
                updateButtons();
                applyBtn.textContent = 'Apply Changes';
            }
        }
    }

    function downloadOrganized() {
        if (!organizedPdf) {
            showToast('warning', 'Please organize the PDF first');
            return;
        }

        DownloadHelpers.downloadBlob(organizedPdf.blob, organizedPdf.filename);
        showToast('success', 'Organized PDF downloaded');
    }

    return {
        render: render
    };

})();

window.OrganizePdfToolController = OrganizePdfToolController;