/**
 * Split PDF - UI Controller
 */

const SplitToolController = (function() {
    'use strict';

    let currentFile = null;
    let totalPages = 0;
    let splitResults = null;
    let page = null;       // This visit's markup, detached once the user opens another tool
    let isSplitting = false;
    let inputVersion = 0;  // Goes up when the file or settings change
    let latestLoad = null;

    function render() {
        var container = document.getElementById('toolContent');
        if (!container) return;

        currentFile = null;
        totalPages = 0;
        isSplitting = false;
        var extractOnly = Router.getCurrentRoute() === 'extract-pages';

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="splitUploadArea">
                    <input type="file" id="splitFileInput" accept=".pdf,application/pdf" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">${extractOnly ? 'Each page you choose becomes its own PDF.' : 'Cut one PDF into several smaller ones.'}</p>
                </div>

                <div id="splitFileInfoContainer" class="file-info" style="display: none;">
                    <span id="splitFileInfo"></span>
                </div>

                <div id="splitPreview" class="preview-area" style="display: none;"></div>

                <div class="settings-group">
                    <div class="field">
                        <label for="splitMethod">How to split</label>
                        <select id="splitMethod">
                            <option value="ranges">By page ranges (You choose what goes in each file)</option>
                            <option value="count">Every few pages (Files of equal length)</option>
                            <option value="pages">Pull out pages (One file for each page)</option>
                            <option value="at">Cut before pages (New file from each page you name)</option>
                        </select>
                    </div>
                </div>

                <div class="settings-group" id="splitSettings">
                    <div id="rangesSettings">
                        <div class="field">
                        <label for="pageRanges">Page ranges</label>
                        <input id="pageRanges" type="text" placeholder="1-3, 5, 8-" autocomplete="off">
                        <p class="hint-text">Each range becomes one file. "8-" means page 8 to the end.</p>
                    </div>
                    </div>
                    <div id="countSettings" style="display: none;">
                        <div class="field">
                        <label for="pagesPerFile">Pages in each file</label>
                        <input id="pagesPerFile" type="number" value="5" min="1" step="1">
                    </div>
                    </div>
                    <div id="pagesSettings" style="display: none;">
                        <div class="field">
                        <label for="extractPages">Pages to pull out</label>
                        <input id="extractPages" type="text" placeholder="1-3, 5, 8-" autocomplete="off">
                        <p class="hint-text">Each page becomes one file. "8-" means page 8 to the end.</p>
                    </div>
                    </div>
                    <div id="atSettings" style="display: none;">
                        <div class="field">
                        <label for="splitAtPages">Cut before these pages</label>
                        <input id="splitAtPages" type="text" placeholder="3,7,10" autocomplete="off">
                        <p class="hint-text">A new file starts at each page you list.</p>
                    </div>
                    </div>
                </div>

                <button type="button" class="btn btn-primary" id="splitPdfBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">content_cut</span> ${extractOnly ? 'Extract pages' : 'Split PDF'}</button>

                <div class="progress-container" role="status">
                    <div class="progress-bar"></div>
                    <div class="progress-text"></div>
                </div>

                <div id="splitResult" class="result-section" style="display: none;">
                    <div class="result-card success" role="status">
                        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        <div>
                            <strong>Your files are ready</strong>
                            <p id="splitResultInfo"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="downloadSplitBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download all</button>
                        <button type="button" class="btn btn-secondary" id="downloadSplitZipBtn"><span class="material-symbols-outlined" aria-hidden="true">folder_zip</span> Download as ZIP</button>
                    </div>
                </div>
            </div>
        `;

        page = container.querySelector('.tool-page');
        clearResult();
        attachEvents();
    }

    /** The created files no longer match what is on screen */
    function clearResult() {
        inputVersion++;
        splitResults = null;
        closePreviewModal();
        document.getElementById('splitResult').style.display = 'none';
        var preview = document.getElementById('splitPreview');
        preview.style.display = 'none';
        preview.innerHTML = '';
    }

    function updateSplitButton() {
        document.getElementById('splitPdfBtn').disabled = isSplitting || !currentFile;
    }

    function countLabel(count, noun) {
        return count + ' ' + noun + (count === 1 ? '' : 's');
    }

    function attachEvents() {
        var fileInput = document.getElementById('splitFileInput');
        var uploadArea = document.getElementById('splitUploadArea');
        var splitBtn = document.getElementById('splitPdfBtn');
        var methodSelect = document.getElementById('splitMethod');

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
                if (!file) return;
                if (Validators.isPDF(file)) {
                    handleFile(file);
                } else {
                    showToast('error', 'Please upload a valid PDF');
                }
            });
        }

        if (methodSelect) {
            methodSelect.addEventListener('change', function() {
                var method = this.value;
                document.getElementById('rangesSettings').style.display = method === 'ranges' ? 'block' : 'none';
                document.getElementById('countSettings').style.display = method === 'count' ? 'block' : 'none';
                document.getElementById('pagesSettings').style.display = method === 'pages' ? 'block' : 'none';
                document.getElementById('atSettings').style.display = method === 'at' ? 'block' : 'none';
                clearResult();
            });
        }

        ['pageRanges', 'pagesPerFile', 'extractPages', 'splitAtPages'].forEach(function(id) {
            document.getElementById(id).addEventListener('input', clearResult);
        });

        if (splitBtn) splitBtn.addEventListener('click', splitPDF);
        document.getElementById('downloadSplitBtn').addEventListener('click', downloadAll);
        document.getElementById('downloadSplitZipBtn').addEventListener('click', downloadZip);
    }

    async function handleFile(file) {
        var visit = page;
        var infoDiv = document.getElementById('splitFileInfoContainer');
        currentFile = null;
        clearResult();
        updateSplitButton();
        infoDiv.style.display = 'none';
        // Settings may change while the file is read, but only the last file picked counts
        var load = latestLoad = {};

        try {
            var pageCount = await PDFProcessor.getPDFPageCount(file);
            if (!visit.isConnected || load !== latestLoad) return;

            currentFile = file;
            totalPages = pageCount;
            infoDiv.style.display = 'block';
            document.getElementById('splitFileInfo').textContent = file.name + ' (' + countLabel(totalPages, 'page') + ', ' + FileHelpers.formatFileSize(file.size) + ')';
            updateSplitButton();

            showToast('success', 'Loaded PDF with ' + countLabel(totalPages, 'page'));

        } catch (error) {
            if (!visit.isConnected || load !== latestLoad) return;
            console.error('Error reading PDF:', error);
            showToast('error', 'Failed to read PDF: ' + error.message);
        }
    }

    async function splitPDF() {
        if (!currentFile) {
            showToast('warning', 'Please upload a PDF first');
            return;
        }

        var splitBtn = document.getElementById('splitPdfBtn');
        var buttonHtml = splitBtn.innerHTML;
        var visit = page;
        var file = currentFile;
        clearResult();
        var version = inputVersion;
        var isOutdated = function() { return !visit.isConnected || version !== inputVersion; };
        isSplitting = true;
        updateSplitButton();
        splitBtn.textContent = 'Splitting...';

        try {
            var method = document.getElementById('splitMethod').value;
            var results;

            switch (method) {
                case 'ranges':
                    var ranges = SplitEngine.parsePageList(document.getElementById('pageRanges').value, totalPages);
                    results = await SplitEngine.splitByRanges(file, ranges, isOutdated);
                    break;

                case 'count':
                    var perFile = Number(document.getElementById('pagesPerFile').value);
                    results = await SplitEngine.splitByPageCount(file, perFile, isOutdated);
                    break;

                case 'pages':
                    var pages = SplitEngine.parsePageList(document.getElementById('extractPages').value, totalPages).flat();
                    results = await SplitEngine.extractPages(file, pages, isOutdated);
                    break;

                case 'at':
                    var atPages = SplitEngine.parsePageList(document.getElementById('splitAtPages').value, totalPages, false).flat();
                    results = await SplitEngine.splitAtPages(file, atPages, isOutdated);
                    break;

                default:
                    throw new Error('Unknown split method');
            }

            if (!visit.isConnected) return;
            if (!results || isOutdated()) {
                showToast('info', 'File or settings changed. Split again.');
                return;
            }

            splitResults = results;

            document.getElementById('splitResult').style.display = 'block';
            document.getElementById('splitResultInfo').textContent = countLabel(results.length, 'file') + ' created';
            document.getElementById('splitPreview').style.display = 'block';
            renderPreviewGrid(results);

            showToast('success', 'Created ' + countLabel(results.length, 'file'));

        } catch (error) {
            if (!visit.isConnected) return;
            console.error('Split error:', error);
            showToast('error', 'Split failed: ' + error.message);
        } finally {
            if (visit.isConnected) {
                window.showProgress(false);
                isSplitting = false;
                updateSplitButton();
                splitBtn.innerHTML = buttonHtml;
            }
        }
    }

    function renderPreviewGrid(results) {
        var preview = document.getElementById('splitPreview');
        var html = '<div class="panel-head"><h2>' + countLabel(results.length, 'new file') + '</h2></div><div class="preview-grid files">';
        for (var i = 0; i < Math.min(results.length, 12); i++) {
            var result = results[i];
            html += `
                <div class="preview-card" id="preview-item-${i}">
                    <div class="page-thumbnail-wrapper">
                        <canvas id="preview-canvas-${i}" class="page-canvas"></canvas>
                        <span id="preview-fallback-${i}" class="no-thumb material-symbols-outlined" style="display: none;" aria-hidden="true">description</span>
                    </div>
                    <div class="file-text"><strong>${FileHelpers.escapeHtml(result.filename)}</strong><span>${countLabel(result.pageCount, 'page')}</span></div>
                    <div class="card-actions">
                        <button type="button" class="btn btn-sm btn-secondary preview-view-btn" data-index="${i}">
                            <span class="material-symbols-outlined" aria-hidden="true">visibility</span> View
                        </button>
                        <button type="button" class="btn btn-sm btn-secondary preview-download-btn" data-index="${i}">
                            <span class="material-symbols-outlined" aria-hidden="true">download</span> Save
                        </button>
                    </div>
                </div>
            `;
        }
        if (results.length > 12) {
            html += '<div class="preview-item more-item">And ' + countLabel(results.length - 12, 'more file') + '</div>';
        }
        html += '</div>';
        preview.innerHTML = html;

        preview.querySelectorAll('.preview-view-btn').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var idx = parseInt(this.getAttribute('data-index'));
                var r = results[idx];
                r.blob.arrayBuffer().then(function(ab) {
                    showPreviewModal(new Uint8Array(ab), r.filename);
                });
            });
        });

        preview.querySelectorAll('.preview-download-btn').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var idx = parseInt(this.getAttribute('data-index'));
                var r = results[idx];
                DownloadHelpers.downloadBlob(r.blob, r.filename);
                showToast('success', 'Downloaded ' + r.filename);
            });
        });

        generateThumbnails(results);
    }

    function closePreviewModal() {
        var modal = document.getElementById('pdf-preview-modal');
        if (modal) modal.remove();
        window.removeEventListener('popstate', closePreviewModal);
    }

    function showPreviewModal(pdfData, filename) {
        closePreviewModal();
        var modal = document.createElement('div');
        modal.id = 'pdf-preview-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-label', filename);
        var opener = document.activeElement;

        modal.innerHTML = `
            <div class="modal-header">
                <h3>${FileHelpers.escapeHtml(filename)}</h3>
                <button type="button" class="btn btn-secondary" id="close-preview-modal">Close</button>
            </div>
            <div id="modal-pdf-pages"></div>
        `;
        document.body.appendChild(modal);

        var closeBtn = document.getElementById('close-preview-modal');
        closeBtn.addEventListener('click', function() {
            closePreviewModal();
            opener.focus();
        });
        modal.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') closeBtn.click();
            if (e.key === 'Tab') e.preventDefault(); // The Close button is the only control
        });
        closeBtn.focus();
        window.addEventListener('popstate', closePreviewModal); // Browser Back leaves the tool

        renderModalPages(pdfData);
    }

    async function renderModalPages(pdfData) {
        var container = document.getElementById('modal-pdf-pages');
        container.innerHTML = '<p class="modal-note" role="status">Loading preview...</p>';
        
        try {
            if (typeof pdfjsLib === 'undefined') {
                throw new Error('pdfjsLib not loaded');
            }
            var loadingTask = pdfjsLib.getDocument({ data: pdfData });
            var pdf = await loadingTask.promise;
            container.innerHTML = ''; 
            
            for (var i = 1; i <= pdf.numPages; i++) {
                var page = await pdf.getPage(i);
                var viewport = page.getViewport({ scale: 1.5 });
                
                var canvas = document.createElement('canvas');
                var context = canvas.getContext('2d');
                canvas.height = viewport.height;
                canvas.width = viewport.width;
                
                container.appendChild(canvas);
                
                await page.render({ canvasContext: context, viewport: viewport }).promise;
            }
        } catch (err) {
            console.error("Error rendering modal PDF", err);
            container.innerHTML = '<p class="modal-note">Could not show this file.</p>';
        }
    }

    async function generateThumbnails(results) {
        if (typeof pdfjsLib === 'undefined') {
            console.warn('pdfjsLib not found, skipping thumbnail generation');
            return;
        }

        for (var i = 0; i < Math.min(results.length, 12); i++) {
            if (results !== splitResults) return;
            var result = results[i];
            try {
                var arrayBuffer = await result.blob.arrayBuffer();
                var loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
                var pdf = await loadingTask.promise;
                var page = await pdf.getPage(1);
                if (results !== splitResults) return;

                var viewport = page.getViewport({ scale: 0.5 });
                var canvas = document.getElementById('preview-canvas-' + i);
                if (!canvas) continue;
                
                var context = canvas.getContext('2d');
                canvas.height = viewport.height;
                canvas.width = viewport.width;
                
                var renderContext = {
                    canvasContext: context,
                    viewport: viewport
                };
                await page.render(renderContext).promise;
            } catch (err) {
                console.error('Error generating thumbnail for', result.filename, err);
                var canvas = document.getElementById('preview-canvas-' + i);
                if (canvas) canvas.style.display = 'none';
                var fallback = document.getElementById('preview-fallback-' + i);
                if (fallback) fallback.style.display = 'flex';
            }
        }
    }

    async function downloadAll() {
        var results = splitResults;
        if (!results || results.length === 0) {
            showToast('warning', 'No files to download');
            return;
        }

        // One at a time: browsers drop some of the files when many downloads start at once
        var downloadBtn = document.getElementById('downloadSplitBtn');
        downloadBtn.disabled = true;
        await DownloadHelpers.downloadMultiple(results, 200);
        downloadBtn.disabled = false;

        showToast('success', 'Downloaded ' + countLabel(results.length, 'file'));
    }

    async function downloadZip() {
        var results = splitResults;
        if (!results || results.length === 0) {
            showToast('warning', 'No files to download');
            return;
        }

        var zipName = currentFile.name.replace(/\.[^/.]+$/, '') + '_split.zip';

        try {
            showToast('info', 'Creating ZIP...');
            
            var files = results.map(function(r) {
                return { filename: r.filename, data: r.blob };
            });
            
            var zip = await ZipHelpers.createZip(files);
            DownloadHelpers.downloadBlob(zip, zipName);
            
            showToast('success', 'ZIP file downloaded');
        } catch (error) {
            console.error('ZIP creation error:', error);
            showToast('error', 'Failed to create ZIP: ' + error.message);
        }
    }

    return { render: render };
})();

window.SplitToolController = SplitToolController;