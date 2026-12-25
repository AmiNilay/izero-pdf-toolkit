/**
 * Crop Tool - UI Controller
 */
const CropToolController = (function() {
    'use strict';

    let currentImage = null;
    let croppedCanvas = null;

    /**
     * Render the tool UI
     */
    function render() {
        const container = document.getElementById('toolContent');
        if (!container) return;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="cropUploadArea">
                    <input type="file" id="cropFileInput" accept="image/*" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">Opens JPG, PNG, WebP, BMP and GIF</p>
                </div>

                <div id="cropFileInfo" class="file-info" style="display: none;">
                    <span id="cropFileDetails"></span>
                </div>

                <p id="cropInfo" class="crop-info" style="display: none;">Drag on the picture to choose what to keep, or type the exact numbers.</p>

                <div class="crop-workspace" style="display: none;">
                    <div class="canvas-wrapper">
                        <canvas id="cropCanvas"></canvas>
                    </div>
                </div>

                <div class="preview-area" id="cropPreview" style="display: none;">
                    <h3>Cropped result</h3>
                    <div id="cropResult" class="preview-box checker"></div>
                </div>

                <div class="settings-group" id="cropSettings">
                    <div class="field-pair">
                        <div class="field">
                        <label for="cropX">Left</label>
                        <input id="cropX" type="number" value="0" min="0">
                    </div>
                        <div class="field">
                        <label for="cropY">Top</label>
                        <input id="cropY" type="number" value="0" min="0">
                    </div>
                        <div class="field">
                        <label for="cropWidth">Width</label>
                        <input id="cropWidth" type="number" value="100" min="1">
                    </div>
                        <div class="field">
                        <label for="cropHeight">Height</label>
                        <input id="cropHeight" type="number" value="100" min="1">
                    </div>
                    </div>
                    <label><input type="checkbox" id="aspectLock"> Lock aspect ratio</label>
                    <label><input type="checkbox" id="showGrid" checked> Show grid</label>
                </div>

                <div class="result-actions" id="cropActions">
                    <button type="button" class="btn btn-primary main-action" id="applyCropBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">crop</span> Crop image</button>
                    <button type="button" class="btn btn-success" id="downloadCropBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">download</span> Download image</button>
                    <button type="button" class="btn btn-secondary" id="resetCropBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Reset selection</button>
                </div>
            </div>
        `;

        attachEvents();
    }

    /**
     * Attach event listeners
     */
    function attachEvents() {
        const fileInput = document.getElementById('cropFileInput');
        const uploadArea = document.getElementById('cropUploadArea');
        const applyBtn = document.getElementById('applyCropBtn');
        const resetBtn = document.getElementById('resetCropBtn');
        const downloadBtn = document.getElementById('downloadCropBtn');
        
        // Coordinate inputs
        const xInput = document.getElementById('cropX');
        const yInput = document.getElementById('cropY');
        const widthInput = document.getElementById('cropWidth');
        const heightInput = document.getElementById('cropHeight');
        const aspectLock = document.getElementById('aspectLock');
        const showGrid = document.getElementById('showGrid');

        // File input
        if (fileInput) {
            fileInput.addEventListener('change', function(e) {
                const file = this.files[0];
                if (file && Validators.isImage(file)) {
                    loadImage(file);
                } else {
                    showToast('error', 'Please upload a valid image');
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
                if (file && Validators.isImage(file)) {
                    loadImage(file);
                }
            });
        }

        // Apply crop
        if (applyBtn) {
            applyBtn.addEventListener('click', applyCrop);
        }

        // Reset crop
        if (resetBtn) {
            resetBtn.addEventListener('click', resetCrop);
        }

        // Download cropped
        if (downloadBtn) {
            downloadBtn.addEventListener('click', downloadCropped);
        }

        // Coordinate inputs
        if (xInput && yInput && widthInput && heightInput) {
            const updateCrop = function() {
                if (!currentImage) return;
                const value = (input, fallback) => {
                    const n = parseInt(input.value, 10);
                    return isNaN(n) ? fallback : n;
                };
                CropEngine.setCropFromCoordinates(
                    value(xInput, 0),
                    value(yInput, 0),
                    value(widthInput, currentImage.width),
                    value(heightInput, currentImage.height),
                    this === heightInput
                );
            };

            [xInput, yInput, widthInput, heightInput].forEach(function(input) {
                input.addEventListener('change', updateCrop);
            });
        }

        // Aspect ratio lock
        if (aspectLock) {
            aspectLock.addEventListener('change', function() {
                if (currentImage) CropEngine.setAspectLock(this.checked);
            });
        }

        // Show grid
        if (showGrid) {
            showGrid.addEventListener('change', function() {
                CropEngine.setGridVisible(this.checked);
            });
        }
    }

    /**
     * Keep the number fields in step with the selection (whole image if there is none)
     */
    function syncInputs(rect) {
        const r = rect || { x: 0, y: 0, width: currentImage.width, height: currentImage.height };
        document.getElementById('cropX').value = r.x;
        document.getElementById('cropY').value = r.y;
        document.getElementById('cropWidth').value = r.width;
        document.getElementById('cropHeight').value = r.height;
    }

    /**
     * Load image for cropping
     */
    async function loadImage(file) {
        try {
            currentImage = await FileHelpers.loadImage(file);
            const canvas = document.getElementById('cropCanvas');
            if (canvas) {
                CropEngine.initCrop(canvas, currentImage, syncInputs);
                CropEngine.setAspectLock(document.getElementById('aspectLock').checked);
                CropEngine.setGridVisible(document.getElementById('showGrid').checked);
                
                // Show workspace and settings
                document.querySelector('.crop-workspace').style.display = 'block';
                document.getElementById('cropInfo').style.display = 'block';
                document.getElementById('applyCropBtn').disabled = false;
                document.getElementById('resetCropBtn').disabled = false;
                
                // Update file info
                const infoDiv = document.getElementById('cropFileInfo');
                const details = document.getElementById('cropFileDetails');
                if (infoDiv && details) {
                    infoDiv.style.display = 'block';
                    details.textContent = file.name + ' (' + FileHelpers.formatFileSize(file.size) + ')';
                }
                
                showToast('success', 'Image loaded. Click and drag to select crop area.');
            }
            
            croppedCanvas = null;
            document.getElementById('downloadCropBtn').disabled = true;
            document.getElementById('cropPreview').style.display = 'none';
        } catch (error) {
            console.error('Error loading image:', error);
            showToast('error', 'Failed to load image: ' + error.message);
        }
    }

    /**
     * Apply crop
     */
    function applyCrop() {
        try {
            croppedCanvas = CropEngine.executeCrop();
            if (croppedCanvas) {
                // Show result
                const preview = document.getElementById('cropPreview');
                const result = document.getElementById('cropResult');
                if (preview && result) {
                    preview.style.display = 'block';
                    result.innerHTML = '';
                    const img = document.createElement('img');
                    img.src = croppedCanvas.toDataURL('image/png');
                    img.alt = 'Cropped result';
                    result.appendChild(img);
                }
                // Enable download
                document.getElementById('downloadCropBtn').disabled = false;
                showToast('success', 'Crop applied successfully');
            }
        } catch (error) {
            console.error('Crop error:', error);
            showToast('error', 'Crop failed: ' + error.message);
        }
    }

    /**
     * Reset crop
     */
    function resetCrop() {
        if (currentImage) {
            CropEngine.resetCrop();
            document.getElementById('cropPreview').style.display = 'none';
            document.getElementById('downloadCropBtn').disabled = true;
            croppedCanvas = null;
            showToast('info', 'Crop selection reset');
        }
    }

    /**
     * Download cropped image
     */
    function downloadCropped() {
        if (!croppedCanvas) {
            showToast('warning', 'Please apply crop first');
            return;
        }
        const format = 'image/png';
        const quality = 0.92;
        const dataURL = croppedCanvas.toDataURL(format, quality);
        const link = document.createElement('a');
        link.download = 'cropped_' + Date.now() + '.png';
        link.href = dataURL;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast('success', 'Cropped image downloaded');
    }

    // Public API
    return {
        render: render
    };
})();

window.CropToolController = CropToolController;