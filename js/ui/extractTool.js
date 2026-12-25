/**
 * Extract Images from PDF - UI Controller
 */

const ExtractToolController = (function() {
    'use strict';

    let currentFile = null;
    let loadingFile = null;
    let extractedImages = [];
    let previewUrls = [];
    let page = null;       // This visit's markup, detached once the user opens another tool
    let isExtracting = false;
    let inputVersion = 0;  // Goes up when the file or settings change

    /**
     * Render the tool UI
     */
    function render() {
        const container = document.getElementById('toolContent');
        if (!container) return;

        currentFile = null;
        loadingFile = null;
        isExtracting = false;

        // ✅ REMOVED: <section class="page active"> wrapper
        container.innerHTML = `
            <div class="tool-page">
                <div class="tool-header">
                    <h2>🔍 Extract Images from PDF</h2>
                    <p>Extract all embedded images from a PDF document</p>
                </div>

                <div class="upload-area" id="extractUploadArea">
                    <input type="file" style="display: none;" id="extractFileInput" accept=".pdf,application/pdf">
                    <div class="upload-icon material-symbols-outlined">upload_file</div>
                    <div class="upload-text">Drop a PDF here or click to browse</div>
                    <div class="upload-hint">Extract images embedded in the PDF</div>
                </div>

                <div id="extractInfo" class="file-info" style="display: none;">
                    <span id="extractFileInfo"></span>
                </div>

                <div class="settings-group">
                    <label>
                        <span class="material-symbols-outlined">image_search</span>
                        Minimum Image Size:
                        <select id="minImageSize">
                            <option value="100">100 bytes</option>
                            <option value="1000">1 KB</option>
                            <option value="10000" selected>10 KB</option>
                            <option value="50000">50 KB</option>
                            <option value="100000">100 KB</option>
                        </select>
                    </label>
                    <label>
                        <span class="material-symbols-outlined">image_search</span>
                        Output Format:
                        <select id="extractFormat">
                            <option value="image/png">PNG</option>
                            <option value="image/jpeg">JPEG</option>
                            <option value="image/webp">WebP</option>
                        </select>
                    </label>
                    <label>
                        <span class="material-symbols-outlined">high_quality</span>
                        Quality (JPEG and WebP):
                        <input type="range" id="extractQuality" min="10" max="100" value="92" class="slider" disabled>
                        <span id="extractQualityValue" class="quality-value">92%</span>
                    </label>
                </div>

                <button class="btn btn-primary" id="extractBtn" disabled>
                    <span class="material-symbols-outlined">image_search</span> Extract Images
                </button>

                <div class="progress-container">
                    <div class="progress-bar"></div>
                    <div class="progress-text"></div>
                </div>

                <div id="extractResult" class="result-section" style="display: none;">
                    <div class="result-card success">
                        <span class="material-symbols-outlined">check_circle</span>
                        <div>
                            <strong>Extraction Complete!</strong>
                            <p id="extractInfoText"></p>
                        </div>
                    </div>
                    <div class="result-actions">
                        <button class="btn btn-success" id="downloadExtractBtn">
                            <span class="material-symbols-outlined">download</span> Download Selected
                        </button>
                        <button class="btn btn-secondary" id="downloadExtractZipBtn">
                            <span class="material-symbols-outlined">folder_zip</span> Download Selected as ZIP
                        </button>
                    </div>
                </div>

                <div id="extractPreview" class="preview-area" style="display: none;"></div>
            </div>
        `;

        page = container.querySelector('.tool-page');
        clearResult();
        attachEvents();
    }

    /** The extracted images no longer match what is on screen */
    function clearResult() {
        inputVersion++;
        extractedImages = [];
        previewUrls.forEach(function(url) { URL.revokeObjectURL(url); });
        previewUrls = [];
        const preview = document.getElementById('extractPreview');
        preview.innerHTML = '';
        preview.style.display = 'none';
        document.getElementById('extractResult').style.display = 'none';
    }

    function onSettingChange() {
        if (extractedImages.length > 0) {
            showToast('info', 'Settings changed. Extract again to apply them.');
        }
        clearResult();
    }

    function updateExtractButton() {
        document.getElementById('extractBtn').disabled = isExtracting || !currentFile;
    }

    /**
     * Attach event listeners
     */
    function attachEvents() {
        const fileInput = document.getElementById('extractFileInput');
        const uploadArea = document.getElementById('extractUploadArea');
        const extractBtn = document.getElementById('extractBtn');
        const downloadBtn = document.getElementById('downloadExtractBtn');
        const downloadZipBtn = document.getElementById('downloadExtractZipBtn');

        // File input
        if (fileInput) {
            fileInput.addEventListener('change', function(e) {
                const file = this.files[0];
                this.value = ''; // So the same file can be picked again
                if (file && Validators.isPDF(file)) {
                    handleFile(file);
                } else {
                    showToast('error', 'Please upload a valid PDF');
                }
            });
        }

        // Drag and drop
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
                const file = e.dataTransfer.files[0];
                if (file && Validators.isPDF(file)) {
                    handleFile(file);
                }
            });
        }

        // Settings
        const format = document.getElementById('extractFormat');
        const quality = document.getElementById('extractQuality');
        format.addEventListener('change', function() {
            quality.disabled = format.value === 'image/png';
            onSettingChange();
        });
        quality.addEventListener('input', function() {
            document.getElementById('extractQualityValue').textContent = this.value + '%';
        });
        quality.addEventListener('change', onSettingChange);
        document.getElementById('minImageSize').addEventListener('change', onSettingChange);

        // Extract
        if (extractBtn) {
            extractBtn.addEventListener('click', extractImages);
        }

        // Download
        if (downloadBtn) {
            downloadBtn.addEventListener('click', downloadSelected);
        }

        if (downloadZipBtn) {
            downloadZipBtn.addEventListener('click', downloadZip);
        }
    }

    /**
     * Handle file upload
     */
    async function handleFile(file) {
        const visit = page;
        currentFile = null;
        loadingFile = file;
        clearResult();
        updateExtractButton();
        document.getElementById('extractInfo').style.display = 'none';
        
        try {
            const info = await PDFProcessor.getPDFInfo(file);
            // Another tool or another file was opened meanwhile
            if (!visit.isConnected || file !== loadingFile) return;
            currentFile = file;
            
            const infoDiv = document.getElementById('extractInfo');
            const infoSpan = document.getElementById('extractFileInfo');
            if (infoDiv && infoSpan) {
                infoDiv.style.display = 'block';
                infoSpan.textContent = '📄 ' + file.name + ' (' + info.totalPages + ' pages, ' + FileHelpers.formatFileSize(file.size) + ')';
            }

            updateExtractButton();
            
            showToast('success', 'Loaded PDF with ' + info.totalPages + ' pages');

        } catch (error) {
            if (!visit.isConnected || file !== loadingFile) return;
            console.error('Error reading PDF:', error);
            showToast('error', 'Failed to read PDF: ' + error.message);
        }
    }

    /**
     * Extract images
     */
    async function extractImages() {
        if (!currentFile) {
            showToast('warning', 'Please upload a PDF first');
            return;
        }

        const extractBtn = document.getElementById('extractBtn');
        const visit = page;
        clearResult();
        const version = inputVersion;
        isExtracting = true;
        updateExtractButton();
        extractBtn.textContent = 'Extracting...';

        try {
            const minSizeSelect = document.getElementById('minImageSize');
            const result = await PDFProcessor.extractImagesFromPDF(currentFile, {
                minSize: parseInt(minSizeSelect.value),
                format: document.getElementById('extractFormat').value,
                quality: parseInt(document.getElementById('extractQuality').value) / 100,
                isCancelled: function() { return !visit.isConnected || version !== inputVersion; }
            });

            if (!visit.isConnected) return;
            if (!result) {
                showToast('info', 'File or settings changed. Extract again.');
                return;
            }

            // What was left out, and why
            const notes = [];
            if (result.tooSmall > 0) {
                notes.push(result.tooSmall + ' smaller than ' + minSizeSelect.selectedOptions[0].text + ' skipped');
            }
            if (result.failed > 0) notes.push(result.failed + ' could not be read');
            if (result.failedPages > 0) notes.push(countText(result.failedPages, 'page') + ' could not be scanned');

            const images = result.images;
            if (images.length === 0) {
                showToast('warning', notes.length > 0 ? 'No images extracted: ' + notes.join(', ') : 'No images found in the PDF');
                return;
            }

            extractedImages = images;
            showPreview(images);
            document.getElementById('extractResult').style.display = 'block';
            document.getElementById('extractInfoText').textContent = [countText(images.length, 'image') + ' extracted'].concat(notes).join(', ');

            showToast(result.failed + result.failedPages > 0 ? 'warning' : 'success',
                ['Extracted ' + countText(images.length, 'image')].concat(notes).join(', '));

        } catch (error) {
            if (!visit.isConnected) return;
            console.error('Extraction error:', error);
            showToast('error', 'Extraction failed: ' + error.message);
        } finally {
            if (visit.isConnected) {
                window.showProgress(false);
                isExtracting = false;
                updateExtractButton();
                extractBtn.textContent = 'Extract Images';
            }
        }
    }

    function countText(count, noun) {
        return count + ' ' + noun + (count === 1 ? '' : 's');
    }

    function getFileName(index) {
        const img = extractedImages[index];
        const ext = img.format.split('/')[1].replace('jpeg', 'jpg');
        return 'image_' + (index + 1) + '_page_' + img.page + '.' + ext;
    }

    /**
     * Show every image with a checkbox and a button to save it
     */
    function showPreview(images) {
        const preview = document.getElementById('extractPreview');
        let html = `
            <div class="preview-header">
                <label class="select-all-label">
                    <input type="checkbox" id="selectAllExtract" class="checkbox" checked>
                    <span>Select All</span>
                </label>
                <span id="extractSelectedCount" class="selected-count"></span>
            </div>
            <div class="preview-grid">
        `;
        images.forEach(function(img, i) {
            const url = URL.createObjectURL(img.blob);
            previewUrls.push(url);
            html += `
                <div class="preview-card">
                    <div class="card-header">
                        <input type="checkbox" class="extract-select" data-index="${i}" aria-label="Select image ${i + 1}" checked>
                        <span class="page-badge">Page ${img.page}</span>
                    </div>
                    <div class="card-image">
                        <img src="${url}" alt="Image ${i + 1}" loading="lazy" style="width:100%;height:120px;object-fit:contain;">
                    </div>
                    <div class="card-actions">
                        <span class="file-size">${img.width} × ${img.height}, ${FileHelpers.formatFileSize(img.size)}</span>
                        <button class="btn btn-sm btn-primary extract-save" data-index="${i}">
                            <span class="material-symbols-outlined">download</span> Save
                        </button>
                    </div>
                </div>
            `;
        });
        preview.innerHTML = html + '</div>';
        preview.style.display = 'block';

        document.getElementById('selectAllExtract').addEventListener('change', function() {
            const isChecked = this.checked;
            preview.querySelectorAll('.extract-select').forEach(function(cb) { cb.checked = isChecked; });
            updateSelection();
        });
        preview.querySelectorAll('.extract-select').forEach(function(cb) {
            cb.addEventListener('change', updateSelection);
        });
        preview.querySelectorAll('.extract-save').forEach(function(btn) {
            btn.addEventListener('click', function() {
                const index = parseInt(this.dataset.index);
                DownloadHelpers.downloadBlob(extractedImages[index].blob, getFileName(index));
            });
        });
        updateSelection();
    }

    /** Files to download for the selected images */
    function getSelectedFiles() {
        return Array.from(document.querySelectorAll('.extract-select:checked'), function(cb) {
            const index = parseInt(cb.dataset.index);
            return { filename: getFileName(index), data: extractedImages[index].blob };
        });
    }

    function updateSelection() {
        const selected = document.querySelectorAll('.extract-select:checked').length;
        document.getElementById('extractSelectedCount').textContent = selected + ' of ' + extractedImages.length + ' selected';
        document.getElementById('selectAllExtract').checked = selected === extractedImages.length;
        document.getElementById('downloadExtractBtn').disabled = selected === 0;
        document.getElementById('downloadExtractZipBtn').disabled = selected === 0;
    }

    /**
     * Download the selected images one by one
     */
    async function downloadSelected() {
        const files = getSelectedFiles();
        if (files.length === 0) {
            showToast('warning', 'No images selected');
            return;
        }

        const downloadBtn = document.getElementById('downloadExtractBtn');
        downloadBtn.disabled = true;
        for (const file of files) {
            DownloadHelpers.downloadBlob(file.data, file.filename);
            // Browsers can drop downloads that are started all at once
            await new Promise(function(resolve) { setTimeout(resolve, 200); });
        }
        downloadBtn.disabled = false;

        showToast('success', 'Downloaded ' + countText(files.length, 'image'));
    }

    /**
     * Download the selected images as ZIP
     */
    async function downloadZip() {
        const files = getSelectedFiles();
        if (files.length === 0) {
            showToast('warning', 'No images selected');
            return;
        }

        try {
            showToast('info', 'Creating ZIP...');
            const zip = await ZipHelpers.createZip(files);
            DownloadHelpers.downloadBlob(zip, 'extracted_images.zip');
            
            showToast('success', 'ZIP file downloaded');
        } catch (error) {
            console.error('ZIP creation error:', error);
            showToast('error', 'Failed to create ZIP: ' + error.message);
        }
    }

    // Public API
    return {
        render: render
    };

})();

window.ExtractToolController = ExtractToolController;