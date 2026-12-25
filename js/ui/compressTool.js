/**
 * Compress Tool - UI Controller with Size Presets
 */

const CompressToolController = (function() {
    'use strict';

    let currentFile = null;
    let compressedResult = null;
    let currentFileType = null;
    let isCompressing = false;
    let isChecking = false;
    let isSigned = false;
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
        isChecking = false;
        isSigned = false;

        var presetButtons = SIZE_PRESETS.map(function(preset) {
            return '<button type="button" class="btn btn-secondary btn-sm size-preset-btn" data-size="' + preset.value + '" aria-pressed="false">' + preset.label + '</button>';
        }).join('');

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="compressUploadArea">
                    <input type="file" id="compressFileInput" accept=".pdf,application/pdf,image/*" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">PDF, JPG, PNG or WebP. Nothing is uploaded.</p>
                </div>

                <div id="compressFileInfo" class="file-info" style="display: none;">
                    <span id="compressFileDetails"></span>
                </div>

                <div id="compressPreview" class="preview-section" style="display: none;">
                    <div class="preview-comparison">
                        <div>
                            <h3>Original</h3>
                            <div id="originalPreview" class="preview-box"></div>
                        </div>
                        <div>
                            <h3>Compressed</h3>
                            <div id="compressedPreview" class="preview-box"></div>
                        </div>
                    </div>
                </div>

                <div class="settings-group">
                    <span class="settings-label">Aim for</span>
                    <div class="mode-toggle" role="group" aria-label="Aim for">
                        <button type="button" class="btn compression-mode active" data-mode="quality" aria-pressed="true">Quality</button>
                        <button type="button" class="btn compression-mode" data-mode="size" aria-pressed="false">File size</button>
                    </div>
                </div>

                <div class="settings-group" id="qualitySettings">
                    <div id="compressLevelLabel"><div class="field">
                        <label for="compressLevel">Compression level</label>
                        <select id="compressLevel">
                            <option value="lossless">Lossless (Only the file structure)</option>
                            <option value="balanced" selected>Balanced (Pictures at 150 DPI)</option>
                            <option value="maximum">Maximum (Pictures at 96 DPI)</option>
                        </select>
                    </div></div>
                    <div id="imageQualityLabel"><div class="field">
                        <div class="field-top"><label for="compressQuality">Picture quality</label><span id="qualityValue">75%</span></div>
                        <input type="range" id="compressQuality" min="10" max="100" value="75">
                    </div></div>
                    <p class="hint-text" id="qualityHint"></p>
                </div>

                <div class="settings-group" id="sizeSettings" style="display: none;">
                    <span class="settings-label">Largest file size</span>
                    <div class="preset-buttons sizes">
                        ${presetButtons}
                    </div>
                    <div class="custom-size-input">
                        <label for="targetSizeInput">Or your own size</label>
                        <div class="size-row">
                            <input type="number" id="targetSizeInput" min="0.1" max="10240" step="any" value="50">
                            <select id="targetSizeUnit" aria-label="Unit" data-plain>
                                <option value="KB">KB</option>
                                <option value="MB">MB</option>
                            </select>
                            <button type="button" class="btn btn-secondary" id="applyTargetSizeBtn">Set</button>
                        </div>
                    </div>
                    <div class="estimate-box" role="status"><span id="sizeEstimateText">Choose a size or type your own</span></div>
                    <p class="hint-text" id="sizeHint"></p>
                </div>

                <div class="settings-group" id="resizeSettings">
                    <label id="resizeLabel"><input type="checkbox" id="resizeImages"> Shrink large pictures</label>
                </div>

                <div id="resizeOptions" class="resize-options" style="display: none;">
                    <div class="field-pair">
                        <div class="field">
                        <label for="maxWidth">Largest width</label>
                        <input id="maxWidth" type="number" value="1920" min="100">
                    </div>
                        <div class="field">
                        <label for="maxHeight">Largest height</label>
                        <input id="maxHeight" type="number" value="1080" min="100">
                    </div>
                    </div>
                </div>

                <div data-slot="options" class="note" id="compressSignedWarning" role="alert" style="display: none;">
                    <span class="material-symbols-outlined" aria-hidden="true">warning</span>
                    <p><strong>This PDF is digitally signed.</strong> Compressing changes the file, so the digital signature will no longer be valid. You can still go on, but keep the original.</p>
                </div>

                <button type="button" class="btn btn-primary" id="compressBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">compress</span> Compress</button>

                <div class="progress-container" role="status">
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
                    <div class="comparison-bar">
                        <div id="sizeComparisonBar" style="width: 100%;"></div>
                        <span id="sizeComparisonText">100%</span>
                    </div>
                    <p class="hint-text" id="compressNote"></p>
                    <div class="result-actions">
                        <button type="button" class="btn btn-success" id="downloadCompressedBtn"><span class="material-symbols-outlined" aria-hidden="true">download</span> Download compressed file</button>
                        <button type="button" class="btn btn-secondary" id="compressAgainBtn"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Compress again</button>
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
        updateSignedWarning();
    }

    /** Once there is a result, its note tells what happened to the signature */
    function updateSignedWarning() {
        document.getElementById('compressSignedWarning').style.display = isSigned && !compressedResult ? '' : 'none';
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
                document.querySelectorAll('.compression-mode').forEach(function(b) { setPressed(b, false); });
                setPressed(this, true);
                var mode = this.dataset.mode;
                document.getElementById('qualitySettings').style.display = mode === 'quality' ? 'flex' : 'none';
                document.getElementById('sizeSettings').style.display = mode === 'size' ? 'flex' : 'none';
                clearResult();
            });
        });

        document.querySelectorAll('.size-preset-btn').forEach(function(btn) {
            btn.addEventListener('click', function() {
                var size = parseInt(this.dataset.size);
                document.querySelectorAll('.size-preset-btn').forEach(function(b) { setPressed(b, false); });
                setPressed(this, true);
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
                document.querySelectorAll('.size-preset-btn').forEach(function(b) { setPressed(b, false); });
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

    function setPressed(btn, on) {
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', on);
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
        isSigned = false;
        isChecking = isPDF;
        document.getElementById('compressBtn').disabled = isCompressing || isChecking;
        var infoDiv = document.getElementById('compressFileInfo');
        var details = document.getElementById('compressFileDetails');
        if (infoDiv && details) {
            infoDiv.style.display = 'block';
            details.textContent = file.name + ' (' + FileHelpers.formatFileSize(file.size) + ')';
        }
        clearResult();
        updateControls();
        showToast('success', 'Loaded ' + file.name);
        if (isPDF) checkSignature(file);
    }

    /** Compressing has to wait for this, so that the warning is seen in time */
    async function checkSignature(file) {
        var visit = page;
        var signed = false;
        try {
            signed = await CompressEngine.isSigned(file);
        } catch (error) {
            // Compressing shows what is wrong with the file
            console.warn('Could not look for a signature:', error);
        }
        if (!visit.isConnected || file !== currentFile) return;
        isSigned = signed;
        isChecking = false;
        document.getElementById('compressBtn').disabled = isCompressing;
        updateSignedWarning();
    }

    async function compressFile() {
        if (!currentFile || isCompressing || isChecking) return;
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
        var buttonHtml = compressBtn.innerHTML;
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
                compressBtn.disabled = isChecking;
                compressBtn.innerHTML = buttonHtml;
            }
        }
    }

    function showResult(result, imageFile) {
        var change = result.reduction >= 0
            ? 'Saved ' + result.reduction.toFixed(1) + '%'
            : 'Larger by ' + (-result.reduction).toFixed(1) + '%';
        var percent = result.compressedSize / result.originalSize * 100;
        document.getElementById('compressResult').style.display = 'block';
        updateSignedWarning();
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