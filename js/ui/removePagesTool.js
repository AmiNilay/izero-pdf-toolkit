/**
 * Remove Pages - UI Controller with Live Preview
 */

const RemovePagesToolController = (function() {
    'use strict';

    var currentFile = null;
    var totalPages = 0;
    var pagesToRemove = new Set();
    var pdfDocument = null;
    var processedPdfBytes = null;
    var page = null;       // This visit's markup, detached once the user opens another tool
    var isRemoving = false;
    var inputVersion = 0;  // Goes up when the file or the selection changes

    function render() {
        var container = document.getElementById('toolContent');
        if (!container) return;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="removeUploadArea">
                    <input type="file" id="removeFileInput" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">You pick the pages to delete on the next screen.</p>
                </div>

                <div id="removeFileInfo" class="file-info" style="display: none;">
                    <span id="removeFileDetails"></span>
                </div>

                <div id="selectionControls" class="selection-controls" style="display: none;">
                    <button type="button" class="btn btn-sm btn-secondary" id="selectAllBtn">Select all</button>
                    <button type="button" class="btn btn-sm btn-secondary" id="deselectAllBtn">Select none</button>
                    <button type="button" class="btn btn-sm btn-secondary" id="invertBtn">Swap selection</button>
                </div>

                <div id="pageGrid" class="remove-page-grid"></div>

                <div class="settings-group">
                    <p class="hint-text">Click the pages you don't need. The others stay as they are, in the same order.</p>
                    <div class="estimate-box" role="status"><span class="selection-count" id="selectionCount">0 pages selected for removal</span></div>
                </div>

                <button type="button" class="btn btn-primary" id="removePagesBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">delete</span> Remove selected pages</button>

                <div class="progress-container" role="status">
                    <div class="progress-bar"></div>
                    <div class="progress-text"></div>
                </div>

                <div id="removeResult" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong>Your PDF is ready</strong>
                            <p id="removeInfoText"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="downloadRemoveBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download PDF</button>
                        <button type="button" class="btn btn-secondary" id="removeAgainBtn"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Start over</button>
                    </div>
                </div>
            </div>
        `;

        page = container.querySelector('.tool-page');
        isRemoving = false;
        resetFile();
        attachEvents();
    }

    /** The processed PDF no longer matches what is on screen */
    function clearResult() {
        inputVersion++;
        processedPdfBytes = null;
        document.getElementById('removeResult').style.display = 'none';
    }

    function resetFile() {
        currentFile = null;
        pdfDocument = null;
        totalPages = 0;
        pagesToRemove.clear();
        document.getElementById('pageGrid').innerHTML = '';
        document.getElementById('selectionControls').style.display = 'none';
        document.getElementById('removeFileInfo').style.display = 'none';
        updateSelectionCount();
    }

    function attachEvents() {
        var fileInput = document.getElementById('removeFileInput');
        var uploadArea = document.getElementById('removeUploadArea');
        var removeBtn = document.getElementById('removePagesBtn');
        var selectAllBtn = document.getElementById('selectAllBtn');
        var deselectAllBtn = document.getElementById('deselectAllBtn');
        var invertBtn = document.getElementById('invertBtn');
        var downloadBtn = document.getElementById('downloadRemoveBtn');
        var removeAgainBtn = document.getElementById('removeAgainBtn');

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

        if (selectAllBtn) selectAllBtn.addEventListener('click', selectAll);
        if (deselectAllBtn) deselectAllBtn.addEventListener('click', deselectAll);
        if (invertBtn) invertBtn.addEventListener('click', invertSelection);
        if (removeBtn) removeBtn.addEventListener('click', removePages);
        if (downloadBtn) downloadBtn.addEventListener('click', downloadPdf);
        if (removeAgainBtn) {
            removeAgainBtn.addEventListener('click', resetFile);
        }
    }

    async function handleFile(file) {
        var visit = page;
        resetFile();
        var version = inputVersion;

        try {
            var arrayBuffer = await FileHelpers.readAsArrayBuffer(file);
            var loadedPdf = await PdfLoader.openWithPdfJs(pdfjsLib.getDocument({ data: arrayBuffer }));
            // Another file was picked, or the tool was left, in the meantime
            if (!visit.isConnected || version !== inputVersion) return;
            currentFile = file;
            pdfDocument = loadedPdf;
            totalPages = pdfDocument.numPages;

            var infoDiv = document.getElementById('removeFileInfo');
            var details = document.getElementById('removeFileDetails');
            if (infoDiv && details) {
                infoDiv.style.display = 'block';
                details.textContent = file.name + ' (' + totalPages + ' page' + (totalPages === 1 ? '' : 's') + ', ' + FileHelpers.formatFileSize(file.size) + ')';
            }

            document.getElementById('selectionControls').style.display = 'flex';
            renderPageGrid();
            updateSelectionCount();
            showToast('success', 'Loaded PDF. Click pages to select them for removal.');

        } catch (error) {
            if (!visit.isConnected || version !== inputVersion) return;
            console.error('Error reading PDF:', error);
            showToast('error', 'Failed to read PDF: ' + error.message);
        }
    }

    async function renderPageGrid() {
        var grid = document.getElementById('pageGrid');
        if (!grid) return;

        var html = '';
        for (var i = 1; i <= totalPages; i++) {
            html += `
                <div class="remove-page-card" data-page="${i}" role="button" tabindex="0" aria-pressed="false" aria-label="Remove page ${i}" onclick="RemovePagesToolController.togglePage(${i})">
                    <div class="page-thumbnail-wrapper">
                        <canvas id="canvas-page-${i}" class="page-canvas"></canvas>
                        <div class="selection-overlay" id="overlay-page-${i}" style="display: none;">
                            <span class="material-symbols-outlined" aria-hidden="true">delete</span>
                        </div>
                    </div>
                    <div class="page-number-badge">Page ${i}</div>
                </div>
            `;
        }
        grid.innerHTML = html;

        grid.querySelectorAll('.remove-page-card').forEach(function(card) {
            card.addEventListener('keydown', function(e) {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                this.click();
            });
        });

        // Render thumbnails, until another file is loaded or the tool is left
        var pdf = pdfDocument;
        for (var i = 1; i <= pdf.numPages && pdf === pdfDocument && grid.isConnected; i++) {
            await renderThumbnail(pdf, i);
        }
    }

    async function renderThumbnail(pdf, pageNum) {
        var canvas = document.getElementById('canvas-page-' + pageNum);
        if (!canvas) return;
        try {
            var page = await pdf.getPage(pageNum);
            
            var ctx = canvas.getContext('2d');
            var viewport = page.getViewport({ scale: 0.4 });
            
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            
            await page.render({
                canvasContext: ctx,
                viewport: viewport
            }).promise;
            
            page.cleanup();
        } catch (e) {
            console.error('Error rendering thumbnail for page ' + pageNum, e);
        }
    }

    function togglePage(pageNum) {
        if (pagesToRemove.has(pageNum)) {
            pagesToRemove.delete(pageNum);
        } else {
            pagesToRemove.add(pageNum);
        }
        updateCardUI(pageNum);
        updateSelectionCount();
    }

    function updateCardUI(pageNum) {
        var card = document.querySelector(`.remove-page-card[data-page="${pageNum}"]`);
        var overlay = document.getElementById('overlay-page-' + pageNum);
        if (!card || !overlay) return;
        card.setAttribute('aria-pressed', pagesToRemove.has(pageNum));

        if (pagesToRemove.has(pageNum)) {
            card.classList.add('selected');
            overlay.style.display = 'flex';
        } else {
            card.classList.remove('selected');
            overlay.style.display = 'none';
        }
    }

    function selectAll() {
        for (var i = 1; i <= totalPages; i++) {
            pagesToRemove.add(i);
            updateCardUI(i);
        }
        updateSelectionCount();
    }

    function deselectAll() {
        pagesToRemove.clear();
        for (var i = 1; i <= totalPages; i++) {
            updateCardUI(i);
        }
        updateSelectionCount();
    }

    function invertSelection() {
        for (var i = 1; i <= totalPages; i++) {
            if (pagesToRemove.has(i)) {
                pagesToRemove.delete(i);
            } else {
                pagesToRemove.add(i);
            }
            updateCardUI(i);
        }
        updateSelectionCount();
    }

    /** Call after every change of the file or the selection */
    function updateSelectionCount() {
        clearResult();
        updateRemoveButton();
        var count = pagesToRemove.size;
        var countText = document.getElementById('selectionCount');
        if (countText) {
            countText.textContent = count + ' page' + (count !== 1 ? 's' : '') + ' selected for removal' +
                (count > 0 && count === totalPages ? '. Keep at least one page.' : '');
        }
    }

    function updateRemoveButton() {
        var count = pagesToRemove.size;
        document.getElementById('removePagesBtn').disabled = isRemoving || count === 0 || count === totalPages;
    }

    async function removePages() {
        if (!currentFile || pagesToRemove.size === 0) {
            showToast('warning', 'Please select at least one page to remove');
            return;
        }

        if (pagesToRemove.size === totalPages) {
            showToast('error', 'You cannot remove all pages from the PDF');
            return;
        }

        var removeBtn = document.getElementById('removePagesBtn');
        var visit = page;
        clearResult();
        var version = inputVersion;
        var removedCount = pagesToRemove.size;
        isRemoving = true;
        updateRemoveButton();
        var buttonHtml = removeBtn.innerHTML;
        removeBtn.textContent = 'Processing...';

        try {
            var { PDFDocument } = window.PDFLib;
            var arrayBuffer = await FileHelpers.readAsArrayBuffer(currentFile);
            var pdf = await PdfLoader.load(arrayBuffer);
            var newPdf = await PDFDocument.create();

            var pagesToKeep = [];
            for (var i = 0; i < totalPages; i++) {
                if (!pagesToRemove.has(i + 1)) {
                    pagesToKeep.push(i);
                }
            }

            var copiedPages = await newPdf.copyPages(pdf, pagesToKeep);
            copiedPages.forEach(function(copiedPage) {
                newPdf.addPage(copiedPage);
            });

            var pdfBytes = await newPdf.save();
            if (!visit.isConnected) return;
            if (version !== inputVersion) {
                showToast('info', 'The file or selection changed. Remove the pages again.');
                return;
            }
            processedPdfBytes = pdfBytes;
            
            document.getElementById('removeResult').style.display = 'block';
            document.getElementById('removeInfoText').textContent = 
                'Removed ' + removedCount + (removedCount === 1 ? ' page. ' : ' pages. ') + pagesToKeep.length + (pagesToKeep.length === 1 ? ' page' : ' pages') + ' left.';

            showToast('success', 'Pages removed successfully!');

        } catch (error) {
            if (!visit.isConnected) return;
            console.error('Error removing pages:', error);
            showToast('error', 'Failed to process PDF: ' + error.message);
        } finally {
            if (visit.isConnected) {
                isRemoving = false;
                updateRemoveButton();
                removeBtn.innerHTML = buttonHtml;
            }
        }
    }

    function downloadPdf() {
        if (!processedPdfBytes) {
            showToast('warning', 'Please process the PDF first');
            return;
        }
        var blob = new Blob([processedPdfBytes], { type: 'application/pdf' });
        var filename = FileHelpers.getFileNameWithoutExtension(currentFile.name) + '_removed.pdf';
        DownloadHelpers.downloadBlob(blob, filename);
        showToast('success', 'PDF downloaded');
    }

    // Expose togglePage to global scope for inline onclick handlers
    return {
        render: render,
        togglePage: togglePage
    };

})();

window.RemovePagesToolController = RemovePagesToolController;