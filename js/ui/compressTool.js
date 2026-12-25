/**
 * Compress Tool - UI Controller with Size Presets
 */

const CompressToolController = (function() {
    'use strict';

    let currentFile = null;
    let compressedResult = null;
    let currentFileType = null;
    let isCompressing = false;
    let page = null;
    let inputVersion = 0;

    // Same as the defaults of the levels in CompressEngine
    const LEVEL_QUALITY = { balanced: 75, maximum: 50 };

    const SIZE_PRESETS = [
        { label: '10 KB', value: 10 }, { label: '20 KB', value: 20 }, { label: '30 KB', value: 30 },
        { label: '40 KB', value: 40 }, { label: '50 KB', value: 50 }, { label: '60 KB', value: 60 },
        { label: '70 KB', value: 70 }, { label: '80 KB', value: 80 }, { label: '90 KB', value: 90 },
        { label: '100 KB', value: 100 }, { label: '200 KB', value: 200 }, { label: '500 KB', value: 500 },
        { label: '1 MB', value: 1024 }
    ];

    function render() {
        var container = document.getElementById('toolContent');
        if (!container) return;

        currentFile = null;
        currentFileType = null;
        isCompressing = false;

        container.innerHTML = `
            <div class="tool-page">
                <div class="tool-header">
                    <h2>📦 Compress Files</h2>
                    <p>Reduce file size for PDFs and images</p>
                </div>

                <div class="upload-area" id="compressUploadArea">
                    <input type="file" style="display: none;" id="compressFileInput" accept=".pdf,application/pdf,image/*">
                    <div class="upload-icon material-symbols-outlined">upload_file</div>
                    <div class="upload-text">Drop a PDF or image here or click to browse</div>
                    <div class="upload-hint">Supports PDF, JPG, PNG, WebP</div>
                </div>

                <div id="compressFileInfo" class="file-info" style="display: none;">
                    <span id="compressFileDetails"></span>
                </div>

                <div class="settings-group">
                    <label class="settings-label">Compression Mode</label>
                    <div class="mode-toggle">
                        <button class="btn btn-primary btn-sm compression-mode active" data-mode="quality">
                            <span class="material-symbols-outlined">tune</span> Quality Based
                        </button>
                        <button class="btn btn-secondary btn-sm compression-mode" data-mode="size">
                            <span class="material-symbols-outlined">target</span> Target Size
                        </button>
                    </div>
                </div>

                <div id="qualitySettings" class="settings-group">
                    <label id="compressLevelLabel">
                        <span class="material-symbols-outlined">signal_cellular_alt</span>
                        Compression Level:
                        <select id="compressLevel">
                            <option value="lossless">Lossless (file structure only)</option>
                            <option value="balanced" selected>Balanced (images for 150 DPI)</option>
                            <option value="maximum">Maximum (images for 96 DPI)</option>
                        </select>
                    </label>
                    <label id="imageQualityLabel">
                        <span class="material-symbols-outlined">high_quality</span>
                        Image Quality:
                        <input type="range" id="compressQuality" min="10" max="100" value="75">
                        <span id="qualityValue">75%</span>
                    </label>
                    <p class="hint-text" id="qualityHint"></p>
                </div>

                <div id="sizeSettings" class="settings-group" style="display: none;">
                    <label class="settings-label">Target File Size</label>
                    <div class="preset-buttons">
                        ${SIZE_PRESETS.map(function(preset) {
                            return `<button class="btn btn-secondary btn-sm size-preset-btn" data-size="${preset.value}">${preset.label}</button>`;
                        }).join('')}
                    </div>
                    <div class="custom-size-input">
                        <label>
                            Custom Size:
                            <input type="number" id="targetSizeInput" min="0.1" max="10240" step="any" value="50">
                            <select id="targetSizeUnit">
                                <option value="KB">KB</option>
                                <option value="MB">MB</option>
                            </select>
                        </label>
                        <button class="btn btn-primary btn-sm" id="applyTargetSizeBtn">Apply</button>
                    </div>
                    <div class="estimate-box">
                        <span id="sizeEstimateText">Select a preset or enter a custom target size</span>
                    </div>
                    <p class="hint-text" id="sizeHint"></p>
                </div>

                <div class="settings-group" id="resizeSettings">
                    <label id="resizeLabel">
                        <input type="checkbox" id="resizeImages">
                        <span class="material-symbols-outlined">aspect_ratio</span> Resize large images
                    </label>
                </div>

                <div id="resizeOptions" class="resize-options" style="display: none;">
                    <label>Max Width: <input type="number" id="maxWidth" value="1920" min="100"></label>
                    <label>Max Height: <input type="number" id="maxHeight" value="1080" min="100"></label>
                </div>

                <button class="btn btn-primary" id="compressBtn" disabled>
                    <span class="material-symbols-outlined">compress</span> Compress
                </button>

                <div class="progress-container">
                    <div class="progress-bar"></div>
                    <div class="progress-text"></div>
                </div>

                <div id="compressResult" class="result-section" style="display: none;">
                    <div class="result-grid">
                        <div class="result-card original">
                            <strong>Original</strong>
                            <p id="originalSizeDisplay"></p>
                            <span id="originalDimensions"></span>
                        </div>
                        <div class="result-card compressed">
                            <strong>Compressed</strong>
                            <p id="compressedSizeDisplay"></p>
                            <span id="compressionReduction"></span>
                        </div>
                    </div>
                    <p class="hint-text" id="compressNote"></p>
                    <div class="comparison-bar">
                        <div id="sizeComparisonBar" style="width: 100%;"></div>
                        <span id="sizeComparisonText">100%</span>
                    </div>
                    <div class="result-actions">
                        <button class="btn btn-success" id="downloadCompressedBtn">
                            <span class="material-symbols-outlined">download</span> Download Compressed
                        </button>
                        <button class="btn btn-secondary" id="compressAgainBtn">
                            <span class="material-symbols-outlined">refresh</span> Compress Again
                        </button>
                    </div>
                </div>

                <div id="compressPreview" class="preview-section" style="display: none;">
                    <h4>Preview</h4>
                    <div class="preview-grid">
                        <div>
                            <p>Original</p>
                            <div id="originalPreview" class="preview-box">
                                <p>No preview</p>
                            </div>
                        </div>
                        <div>
                            <p>Compressed</p>
                            <div id="compressedPreview" class="preview-box">
                                <p>No preview</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        page = container.querySelector('.tool-page');
        clearResult();
        updateControls();
        attachEvents();
    }

    /** The compressed file no longer matches what is on screen */
    function clearResult() {
        inputVersion++;
        compressedResult = null;
        document.getElementById('compressResult').style.display = 'none';
        document.getElementById('compressPreview').style.display = 'none';
    }

    /** Show only the settings that do something for the type of file */
    function updateControls() {
        var isPDF = currentFileType === 'pdf';
        var isImage = currentFileType === 'image';
        var level = document.getElementById('compressLevel').value;
        var show = function(id, visible) { document.getElementById(id).style.display = visible ? '' : 'none'; };

        show('compressLevelLabel', !isImage);
        show('imageQualityLabel', isImage || level !== 'lossless');
        show('resizeSettings', !isPDF);
        document.getElementById('resizeOptions').style.display =
            !isPDF && document.getElementById('resizeImages').checked ? 'block' : 'none';

        var pdfHint = level === 'lossless'
            ? 'PDF: nothing changes on the pages. Usually saves little.'
            : 'PDF: recompresses RGB and gray images, and shrinks those with more pixels than needed. Text stays selectable.';
        var imageHint = 'PNG and other formats without a quality setting are saved as JPG, or WebP if transparent, when that is smaller.';
        document.getElementById('qualityHint').textContent =
            isPDF ? pdfHint : isImage ? imageHint : pdfHint + ' Images: ' + imageHint;

        var pdfSizeHint = 'PDF: images are recompressed first. Only if that is not enough, every page becomes a picture and text can no longer be selected.';
        var imageSizeHint = 'Images: quality is lowered first, then the pixel size. PNG may be saved as JPG or WebP.';
        document.getElementById('sizeHint').textContent =
            isPDF ? pdfSizeHint : isImage ? imageSizeHint : pdfSizeHint + ' ' + imageSizeHint;
    }

    /** Returns the chosen target in KB, or null if it is not valid */
    function getTargetSizeKB() {
        var size = parseFloat(document.getElementById('targetSizeInput').value);
        if (!(size > 0)) return null;
        return document.getElementById('targetSizeUnit').value === 'MB' ? size * 1024 : size;
    }

    function attachEvents() {
        var fileInput = document.getElementById('compressFileInput');
        var uploadArea = document.getElementById('compressUploadArea');
        var compressBtn = document.getElementById('compressBtn');
        var downloadBtn = document.getElementById('downloadCompressedBtn');
        var compressAgainBtn = document.getElementById('compressAgainBtn');
        var qualityRange = document.getElementById('compressQuality');
        var qualityLabel = document.getElementById('qualityValue');
        var resizeCheck = document.getElementById('resizeImages');
        var targetSizeInput = document.getElementById('targetSizeInput');
        var applyTargetSizeBtn = document.getElementById('applyTargetSizeBtn');

        document.querySelectorAll('.compression-mode').forEach(function(btn) {
            btn.addEventListener('click', function() {
                document.querySelectorAll('.compression-mode').forEach(function(b) { b.classList.remove('active'); });
                this.classList.add('active');
                var mode = this.dataset.mode;
                document.getElementById('qualitySettings').style.display = mode === 'quality' ? 'flex' : 'none';
                document.getElementById('sizeSettings').style.display = mode === 'size' ? 'flex' : 'none';
                clearResult();
            });
        });

        document.querySelectorAll('.size-preset-btn').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var size = parseInt(this.dataset.size);
                document.querySelectorAll('.size-preset-btn').forEach(function(b) { b.classList.remove('active'); });
                this.classList.add('active');
                targetSizeInput.value = size;
                document.getElementById('targetSizeUnit').value = 'KB';
                updateSizeEstimate(size, 'KB');
                clearResult();
                showToast('info', 'Target size set to ' + size + ' KB');
            });
        });

        if (applyTargetSizeBtn) {
            applyTargetSizeBtn.addEventListener('click', function() {
                var size = parseFloat(targetSizeInput.value);
                var unit = document.getElementById('targetSizeUnit').value;
                if (!getTargetSizeKB()) {
                    showToast('error', 'Please enter a valid size');
                    return;
                }
                document.querySelectorAll('.size-preset-btn').forEach(function(b) { b.classList.remove('active'); });
                updateSizeEstimate(size, unit);
                showToast('info', 'Target size set to ' + size + ' ' + unit);
            });
        }

        if (qualityRange && qualityLabel) {
            qualityRange.addEventListener('input', function() {
                qualityLabel.textContent = this.value + '%';
            });
        }

        document.getElementById('compressLevel').addEventListener('change', function() {
            if (LEVEL_QUALITY[this.value]) {
                qualityRange.value = LEVEL_QUALITY[this.value];
                qualityLabel.textContent = qualityRange.value + '%';
            }
            updateControls();
        });

        if (resizeCheck) resizeCheck.addEventListener('change', updateControls);

        ['compressLevel', 'compressQuality', 'targetSizeInput', 'targetSizeUnit', 'resizeImages', 'maxWidth', 'maxHeight'].forEach(function(id) {
            document.getElementById(id).addEventListener('input', clearResult);
        });

        if (fileInput) {
            fileInput.addEventListener('change', function(e) {
                var file = this.files[0];
                this.value = ''; // So the same file can be picked again
                if (file) handleFile(file);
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
                if (file) handleFile(file);
            });
        }

        if (compressBtn) compressBtn.addEventListener('click', compressFile);
        if (downloadBtn) downloadBtn.addEventListener('click', downloadCompressed);
        if (compressAgainBtn) {
            compressAgainBtn.addEventListener('click', function() {
                clearResult();
                document.getElementById('compressBtn').disabled = false;
                showToast('info', 'Ready to compress again');
            });
        }
    }

    function updateSizeEstimate(size, unit) {
        var text = document.getElementById('sizeEstimateText');
        if (!text) return;
        var sizeInKB = unit === 'MB' ? size * 1024 : size;
        text.textContent = 'Target: ' + size + ' ' + unit + ' (' + sizeInKB + ' KB)';
    }

    function handleFile(file) {
        var isPDF = Validators.isPDF(file);
        var isImage = Validators.isImage(file);
        if (!isPDF && !isImage) {
            showToast('error', 'Please upload a PDF or image file');
            return;
        }
        if (!Validators.checkFileSize(file, 100)) {
            showToast('error', 'File is too large. Maximum size is 100MB');
            return;
        }
        currentFile = file;
        currentFileType = isPDF ? 'pdf' : 'image';
        document.getElementById('compressBtn').disabled = isCompressing;
        var infoDiv = document.getElementById('compressFileInfo');
        var details = document.getElementById('compressFileDetails');
        if (infoDiv && details) {
            infoDiv.style.display = 'block';
            var typeIcon = isPDF ? '📄' : '🖼️';
            details.textContent = typeIcon + ' ' + file.name + ' (' + FileHelpers.formatFileSize(file.size) + ')';
        }
        clearResult();
        updateControls();
        showToast('success', 'Loaded ' + file.name);
    }

    async function compressFile() {
        if (!currentFile || isCompressing) return;
        var file = currentFile;
        var isPDF = currentFileType === 'pdf';
        var activeMode = document.querySelector('.compression-mode.active');
        var targetKB = null;
        if (activeMode && activeMode.dataset.mode === 'size') {
            targetKB = getTargetSizeKB();
            if (!targetKB) {
                showToast('error', 'Please enter a valid size');
                return;
            }
        }

        var compressBtn = document.getElementById('compressBtn');
        var visit = page;
        clearResult();
        var version = inputVersion;
        isCompressing = true;
        compressBtn.disabled = true;
        compressBtn.textContent = 'Compressing...';

        try {
            var quality = parseInt(document.getElementById('compressQuality').value);
            var result;

            if (isPDF) {
                result = await CompressEngine.compressPDF(file, {
                    strategy: document.getElementById('compressLevel').value,
                    imageQuality: quality,
                    targetSizeKB: targetKB,
                    onProgress: function(percentage, text) {
                        // Stops the work when nobody waits for it any more
                        if (!visit.isConnected || version !== inputVersion) throw new Error('Cancelled');
                        window.showProgress(true, percentage, text);
                    }
                });
            } else {
                var resize = document.getElementById('resizeImages').checked;
                var imageOptions = {
                    quality: quality,
                    maxWidth: resize ? parseInt(document.getElementById('maxWidth').value) : null,
                    maxHeight: resize ? parseInt(document.getElementById('maxHeight').value) : null
                };
                result = targetKB
                    ? await CompressEngine.compressToTargetSize(file, targetKB, imageOptions)
                    : await CompressEngine.compressImage(file, imageOptions);
            }
            if (!visit.isConnected) return;
            if (version !== inputVersion) throw new Error('Cancelled');

            compressedResult = {
                blob: isPDF ? result.pdfBlob : result.blob,
                name: isPDF ? FileHelpers.getFileNameWithoutExtension(file.name) + '_compressed.pdf' : result.file.name
            };
            showResult(result, isPDF ? null : file);
        } catch (error) {
            if (!visit.isConnected) return;
            if (version !== inputVersion) {
                showToast('info', 'File or settings changed. Compress again.');
                return;
            }
            console.error('Compression error:', error);
            showToast('error', 'Compression failed: ' + error.message);
        } finally {
            if (visit.isConnected) {
                window.showProgress(false);
                isCompressing = false;
                compressBtn.disabled = false;
                compressBtn.textContent = 'Compress';
            }
        }
    }

    function showResult(result, imageFile) {
        var change = result.reduction >= 0
            ? 'Saved ' + result.reduction.toFixed(1) + '%'
            : 'Larger by ' + (-result.reduction).toFixed(1) + '%';
        var percent = result.compressedSize / result.originalSize * 100;
        document.getElementById('compressResult').style.display = 'block';
        document.getElementById('originalSizeDisplay').textContent = FileHelpers.formatFileSize(result.originalSize);
        document.getElementById('compressedSizeDisplay').textContent = FileHelpers.formatFileSize(result.compressedSize);
        document.getElementById('compressionReduction').textContent = change;
        document.getElementById('compressNote').textContent = result.note;
        document.getElementById('sizeComparisonBar').style.width = Math.min(100, percent) + '%';
        document.getElementById('sizeComparisonText').textContent = Math.round(percent) + '% of original';

        if (imageFile) {
            showPreview('originalPreview', imageFile);
            showPreview('compressedPreview', compressedResult.blob);
            document.getElementById('compressPreview').style.display = 'block';
        }

        if (result.achieved === false || result.rasterized) {
            showToast('warning', result.note, 6000);
        } else if (result.unchanged) {
            showToast('info', result.note);
        } else {
            showToast('success', 'Compressed! ' + change);
        }
    }

    function showPreview(id, blob) {
        var img = FileHelpers.createPreviewImage(blob);
        img.style.cssText = 'max-width:100%;max-height:200px;border-radius:var(--md-shape-small);';
        document.getElementById(id).replaceChildren(img);
    }

    function downloadCompressed() {
        if (!compressedResult) {
            showToast('warning', 'Please compress a file first');
            return;
        }
        DownloadHelpers.downloadBlob(compressedResult.blob, compressedResult.name);
        showToast('success', 'Downloaded compressed file');
    }

    return { render: render };
})();

window.CompressToolController = CompressToolController;