/**
 * Image Editor - UI Controller
 * Features: Circle Crop, Square Crop, Round Corners, Rotate, Flip, Watermark
 */

const ImageEditorToolController = (function() {
    'use strict';

    let currentImage = null;
    let originalImage = null;
    let editedCanvas = null;
    let originalFile = null;

    // Watermark settings
    let watermarkText = 'iZeroPDF';
    let watermarkPosition = 'center';

    function render() {
        var container = document.getElementById('toolContent');
        if (!container) return;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="editorUploadArea">
                    <input type="file" id="editorFileInput" accept="image/*" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">Opens JPG, PNG, WebP, BMP and GIF</p>
                </div>

                <div id="editorFileInfo" class="file-info" style="display: none;">
                    <span id="editorFileDetails"></span>
                </div>

                <div class="viewer checker" id="editorPreview"></div>

                <div class="settings-group">
                    <span class="settings-label">Shape</span>
                    <div class="editor-buttons three">
                        <button type="button" class="btn btn-secondary btn-sm" id="cropCircleBtn"><span class="material-symbols-outlined" aria-hidden="true">circle</span> Circle</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="cropSquareBtn"><span class="material-symbols-outlined" aria-hidden="true">crop_square</span> Square</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="cropRoundBtn"><span class="material-symbols-outlined" aria-hidden="true">rounded_corner</span> Rounded</button>
                    </div>
                    <div class="field">
                        <div class="field-top"><label for="cornerRadius">Corner radius</label><span id="cornerRadiusLabel">30px</span></div>
                        <input type="range" id="cornerRadius" min="0" max="100" value="30">
                    </div>
                </div>

                <div class="settings-group">
                    <span class="settings-label">Turn and flip</span>
                    <div class="editor-buttons">
                        <button type="button" class="btn btn-secondary btn-sm" id="rotateLeftBtn"><span class="material-symbols-outlined" aria-hidden="true">rotate_left</span> Turn left</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="rotateRightBtn"><span class="material-symbols-outlined" aria-hidden="true">rotate_right</span> Turn right</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="flipHorizontalBtn"><span class="material-symbols-outlined" aria-hidden="true">flip</span> Flip sideways</button>
                        <button type="button" class="btn btn-secondary btn-sm flip-v" id="flipVerticalBtn"><span class="material-symbols-outlined" aria-hidden="true">flip</span> Flip over</button>
                    </div>
                </div>

                <div class="settings-group">
                    <div class="field">
                        <label for="watermarkText">Watermark</label>
                        <input id="watermarkText" type="text" value="iZeroPDF">
                    </div>
                    <div class="field">
                        <label for="watermarkPosition">Position</label>
                        <select id="watermarkPosition" data-mark="Aa">
                            <option value="top-left">Top Left</option>
                            <option value="top-center">Top Center</option>
                            <option value="top-right">Top Right</option>
                            <option value="center" selected>Center</option>
                            <option value="bottom-left">Bottom Left</option>
                            <option value="bottom-center">Bottom Center</option>
                            <option value="bottom-right">Bottom Right</option>
                        </select>
                    </div>
                    <div class="field">
                        <div class="field-top"><label for="watermarkOpacity">Opacity</label><span id="watermarkOpacityLabel">50%</span></div>
                        <input type="range" id="watermarkOpacity" min="10" max="100" value="50">
                    </div>
                    <button type="button" class="btn btn-secondary btn-sm" id="applyWatermarkBtn"><span class="material-symbols-outlined" aria-hidden="true">branding_watermark</span> Add watermark</button>
                </div>

                <div class="result-actions">
                    <button type="button" class="btn btn-primary main-action" id="downloadEditorBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">download</span> Download image</button>
                    <button type="button" class="btn btn-secondary" id="resetEditorBtn"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Undo all changes</button>
                </div>

                <div class="progress-container" role="status">
                    <div class="progress-bar"></div>
                    <div class="progress-text"></div>
                </div>
            </div>
        `;

        attachEvents();
    }

    function attachEvents() {
        var fileInput = document.getElementById('editorFileInput');
        var uploadArea = document.getElementById('editorUploadArea');
        var downloadBtn = document.getElementById('downloadEditorBtn');
        var resetBtn = document.getElementById('resetEditorBtn');

        // File input
        if (fileInput) {
            fileInput.addEventListener('change', function(e) {
                var file = this.files[0];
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
                var file = e.dataTransfer.files[0];
                if (file && Validators.isImage(file)) {
                    loadImage(file);
                }
            });
        }

        // Crop buttons
        document.getElementById('cropCircleBtn').addEventListener('click', function() {
            applyCrop('circle');
        });
        document.getElementById('cropSquareBtn').addEventListener('click', function() {
            applyCrop('square');
        });
        document.getElementById('cropRoundBtn').addEventListener('click', function() {
            applyCrop('round');
        });

        // Rotate buttons
        document.getElementById('rotateLeftBtn').addEventListener('click', function() {
            applyRotate(-90);
        });
        document.getElementById('rotateRightBtn').addEventListener('click', function() {
            applyRotate(90);
        });

        // Flip buttons
        document.getElementById('flipHorizontalBtn').addEventListener('click', function() {
            applyFlip('horizontal');
        });
        document.getElementById('flipVerticalBtn').addEventListener('click', function() {
            applyFlip('vertical');
        });

        // Watermark
        document.getElementById('applyWatermarkBtn').addEventListener('click', applyWatermark);

        // Corner radius slider
        var radiusSlider = document.getElementById('cornerRadius');
        var radiusLabel = document.getElementById('cornerRadiusLabel');
        if (radiusSlider && radiusLabel) {
            radiusSlider.addEventListener('input', function() {
                radiusLabel.textContent = this.value + 'px';
            });
        }

        // Watermark opacity slider
        var opacitySlider = document.getElementById('watermarkOpacity');
        var opacityLabel = document.getElementById('watermarkOpacityLabel');
        if (opacitySlider && opacityLabel) {
            opacitySlider.addEventListener('input', function() {
                opacityLabel.textContent = this.value + '%';
            });
        }

        // Download and Reset
        if (downloadBtn) {
            downloadBtn.addEventListener('click', downloadEdited);
        }
        if (resetBtn) {
            resetBtn.addEventListener('click', resetImage);
        }
    }

    async function loadImage(file) {
        try {
            originalFile = file;
            originalImage = await FileHelpers.loadImage(file);
            currentImage = originalImage;

            // Show file info
            var infoDiv = document.getElementById('editorFileInfo');
            var details = document.getElementById('editorFileDetails');
            if (infoDiv && details) {
                infoDiv.style.display = 'block';
                details.textContent = file.name + ' (' + currentImage.width + ' × ' + currentImage.height + ')';
            }

            // Show preview
            var preview = document.getElementById('editorPreview');
            if (preview) {
                var canvas = CanvasHelpers.imageToCanvas(currentImage);
                preview.innerHTML = '<img src="' + canvas.toDataURL('image/png') + '">';
                editedCanvas = canvas;
            }

            document.getElementById('downloadEditorBtn').disabled = false;
            showToast('success', 'Image loaded: ' + currentImage.width + '×' + currentImage.height);

        } catch (error) {
            console.error('Error loading image:', error);
            showToast('error', 'Failed to load image: ' + error.message);
        }
    }

    function updatePreview(canvas) {
        var preview = document.getElementById('editorPreview');
        if (!preview || !canvas) return;

        editedCanvas = canvas;
        preview.innerHTML = '<img src="' + canvas.toDataURL('image/png') + '">';
        document.getElementById('downloadEditorBtn').disabled = false;
    }

    function applyCrop(type) {
        if (!currentImage) {
            showToast('warning', 'Please load an image first');
            return;
        }

        var canvas = CanvasHelpers.imageToCanvas(currentImage);
        var ctx = canvas.getContext('2d');
        var width = canvas.width;
        var height = canvas.height;

        // Calculate crop size
        var size = Math.min(width, height);
        var x = Math.floor((width - size) / 2);
        var y = Math.floor((height - size) / 2);

        // Create new canvas for cropped image
        var cropCanvas = document.createElement('canvas');
        var cropCtx = cropCanvas.getContext('2d');

        if (type === 'square') {
            // Square crop
            cropCanvas.width = size;
            cropCanvas.height = size;
            cropCtx.drawImage(canvas, x, y, size, size, 0, 0, size, size);

        } else if (type === 'circle') {
            // Circle crop
            cropCanvas.width = size;
            cropCanvas.height = size;
            
            // Draw circle clip
            cropCtx.beginPath();
            cropCtx.arc(size/2, size/2, size/2, 0, Math.PI * 2);
            cropCtx.closePath();
            cropCtx.clip();

            // Draw image
            cropCtx.drawImage(canvas, x, y, size, size, 0, 0, size, size);

            // Add border
            cropCtx.strokeStyle = '#1a73e8';
            cropCtx.lineWidth = 3;
            cropCtx.beginPath();
            cropCtx.arc(size/2, size/2, size/2 - 1, 0, Math.PI * 2);
            cropCtx.stroke();

        } else if (type === 'round') {
            // Round corners
            var radius = Math.min(parseInt(document.getElementById('cornerRadius').value, 10), size / 2);
            cropCanvas.width = width;
            cropCanvas.height = height;

            // Draw rounded rectangle
            cropCtx.beginPath();
            cropCtx.moveTo(radius, 0);
            cropCtx.lineTo(width - radius, 0);
            cropCtx.quadraticCurveTo(width, 0, width, radius);
            cropCtx.lineTo(width, height - radius);
            cropCtx.quadraticCurveTo(width, height, width - radius, height);
            cropCtx.lineTo(radius, height);
            cropCtx.quadraticCurveTo(0, height, 0, height - radius);
            cropCtx.lineTo(0, radius);
            cropCtx.quadraticCurveTo(0, 0, radius, 0);
            cropCtx.closePath();
            cropCtx.clip();

            cropCtx.drawImage(canvas, 0, 0);
        }

        currentImage = cropCanvas;
        updatePreview(cropCanvas);
        showToast('success', 'Applied ' + type + ' crop');
    }

    function applyRotate(degrees) {
        if (!currentImage) {
            showToast('warning', 'Please load an image first');
            return;
        }

        var canvas = CanvasHelpers.rotateImage(currentImage, degrees);
        currentImage = canvas;
        updatePreview(canvas);
        showToast('success', 'Rotated ' + degrees + '°');
    }

    function applyFlip(type) {
        if (!currentImage) {
            showToast('warning', 'Please load an image first');
            return;
        }

        // Start from an empty canvas, or the unflipped image shows through transparent areas
        var canvas = document.createElement('canvas');
        canvas.width = currentImage.width;
        canvas.height = currentImage.height;
        var ctx = canvas.getContext('2d');

        if (type === 'horizontal') {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
        } else if (type === 'vertical') {
            ctx.translate(0, canvas.height);
            ctx.scale(1, -1);
        }

        ctx.drawImage(currentImage, 0, 0);
        currentImage = canvas;
        updatePreview(canvas);
        showToast('success', 'Flipped ' + type);
    }

    function applyWatermark() {
        if (!currentImage) {
            showToast('warning', 'Please load an image first');
            return;
        }

        var text = document.getElementById('watermarkText').value || 'iZeroPDF';
        var position = document.getElementById('watermarkPosition').value;
        var opacity = parseInt(document.getElementById('watermarkOpacity').value) / 100;

        var canvas = CanvasHelpers.imageToCanvas(currentImage);

        // Draw the text on its own layer, so that the opacity applies once to all of it
        var layer = document.createElement('canvas');
        layer.width = canvas.width;
        layer.height = canvas.height;
        var ctx = layer.getContext('2d');

        // Watermark settings
        var fontSize = Math.min(canvas.width, canvas.height) / 12;
        ctx.font = 'bold ' + fontSize + 'px Inter, Arial, sans-serif';

        // Shrink long text to fit between the margins
        var fit = canvas.width / (ctx.measureText(text).width + fontSize * 4);
        if (fit < 1) {
            fontSize *= fit;
            ctx.font = 'bold ' + fontSize + 'px Inter, Arial, sans-serif';
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Calculate position
        var x = canvas.width / 2;
        var y = canvas.height / 2;

        switch(position) {
            case 'top-left':
                x = fontSize * 2;
                y = fontSize * 2;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'top';
                break;
            case 'top-center':
                x = canvas.width / 2;
                y = fontSize * 2;
                ctx.textBaseline = 'top';
                break;
            case 'top-right':
                x = canvas.width - fontSize * 2;
                y = fontSize * 2;
                ctx.textAlign = 'right';
                ctx.textBaseline = 'top';
                break;
            case 'bottom-left':
                x = fontSize * 2;
                y = canvas.height - fontSize * 2;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'bottom';
                break;
            case 'bottom-center':
                x = canvas.width / 2;
                y = canvas.height - fontSize * 2;
                ctx.textBaseline = 'bottom';
                break;
            case 'bottom-right':
                x = canvas.width - fontSize * 2;
                y = canvas.height - fontSize * 2;
                ctx.textAlign = 'right';
                ctx.textBaseline = 'bottom';
                break;
            default: // center
                break;
        }

        // Draw watermark with shadow
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetX = 2;
        ctx.shadowOffsetY = 2;

        ctx.fillStyle = '#fff';
        ctx.fillText(text, x, y);

        // Draw outline for better visibility
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.lineWidth = 2;
        ctx.strokeText(text, x, y);

        // Draw again on top
        ctx.fillText(text, x, y);

        var canvasCtx = canvas.getContext('2d');
        canvasCtx.globalAlpha = opacity;
        canvasCtx.drawImage(layer, 0, 0);

        currentImage = canvas;
        updatePreview(canvas);
        showToast('success', 'Watermark applied');
    }

    function resetImage() {
        if (originalImage) {
            currentImage = originalImage;
            var canvas = CanvasHelpers.imageToCanvas(currentImage);
            updatePreview(canvas);
            showToast('info', 'Image reset to original');
        } else {
            showToast('warning', 'No image to reset');
        }
    }

    function downloadEdited() {
        if (!editedCanvas) {
            showToast('warning', 'Please edit an image first');
            return;
        }

        var dataURL = editedCanvas.toDataURL('image/png', 0.92);
        var link = document.createElement('a');
        var name = originalFile ? FileHelpers.getFileNameWithoutExtension(originalFile.name) : 'image';
        link.download = name + '_edited.png';
        link.href = dataURL;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        showToast('success', 'Edited image downloaded');
    }

    return {
        render: render
    };

})();

window.ImageEditorToolController = ImageEditorToolController;