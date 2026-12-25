/**
 * Watermark Tool - UI Controller
 */
const WatermarkToolController = (function() {
    'use strict';
    
    let currentImage = null;

    function render() {
        const container = document.getElementById('toolContent');
        if (!container) return;
        currentImage = null;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="wmUploadArea">
                    <input type="file" id="wmFileInput" accept="image/*" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">Opens JPG, PNG, WebP, BMP and GIF</p>
                </div>

                <div id="wmInfo" class="file-info" style="display: none;">
                    <span id="wmFileDetails"></span>
                </div>

                <div class="canvas-container checker" id="wmCanvasContainer" style="display: none;">
                    <canvas id="wmCanvas"></canvas>
                </div>

                <div class="settings-group" id="wmSettings">
                    <div class="field">
                        <label for="wmText">Text</label>
                        <input id="wmText" type="text" value="iZeroPDF">
                    </div>
                    <div class="field">
                        <div class="field-top"><label for="wmSize">Text size</label><span id="wmSizeValue">60px</span></div>
                        <input type="range" id="wmSize" min="20" max="200" value="60">
                    </div>
                    <div class="field">
                        <div class="field-top"><label for="wmOpacity">Opacity</label><span id="wmOpacityValue">0.5</span></div>
                        <input type="range" id="wmOpacity" min="0.1" max="1" step="0.1" value="0.5">
                    </div>
                    <div class="field">
                        <label for="wmColor">Color</label>
                        <input id="wmColor" type="color" value="#ffffff">
                    </div>
                </div>

                <div class="result-actions" id="wmActions">
                    <button type="button" class="btn btn-primary main-action" id="downloadWmBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">download</span> Download image</button>
                </div>
            </div>
        `;

        attachEvents();
    }

    function attachEvents() {
        const fileInput = document.getElementById('wmFileInput');
        const uploadArea = document.getElementById('wmUploadArea');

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

        // Settings event listeners
        const wmText = document.getElementById('wmText');
        const wmSize = document.getElementById('wmSize');
        const wmSizeValue = document.getElementById('wmSizeValue');
        const wmOpacity = document.getElementById('wmOpacity');
        const wmOpacityValue = document.getElementById('wmOpacityValue');
        const wmColor = document.getElementById('wmColor');

        if (wmText) wmText.addEventListener('input', draw);
        if (wmSize) {
            wmSize.addEventListener('input', function() {
                if (wmSizeValue) wmSizeValue.textContent = this.value + 'px';
                draw();
            });
        }
        if (wmOpacity) {
            wmOpacity.addEventListener('input', function() {
                if (wmOpacityValue) wmOpacityValue.textContent = this.value;
                draw();
            });
        }
        if (wmColor) wmColor.addEventListener('input', draw);

        document.getElementById('downloadWmBtn').addEventListener('click', download);
    }

    function loadImage(file) {
        if (!file) return;
        
        const reader = new FileReader();
        reader.onload = function(e) {
            const img = new Image();
            img.onload = function() {
                currentImage = img;
                
                // Show UI elements
                document.getElementById('wmCanvasContainer').style.display = 'block';
                document.getElementById('downloadWmBtn').disabled = false;
                
                // Show file info
                const infoDiv = document.getElementById('wmInfo');
                const details = document.getElementById('wmFileDetails');
                if (infoDiv && details) {
                    infoDiv.style.display = 'block';
                    details.textContent = file.name + ' (' + FileHelpers.formatFileSize(file.size) + ')';
                }
                
                draw();
                showToast('success', 'Image loaded successfully');
            };
            img.onerror = function() {
                showToast('error', 'Failed to load image');
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    }

    function draw() {
        const canvas = document.getElementById('wmCanvas');
        const ctx = canvas.getContext('2d');
        if (!currentImage || !canvas) return;

        canvas.width = currentImage.width;
        canvas.height = currentImage.height;
        
        // Draw original image
        ctx.drawImage(currentImage, 0, 0);

        const text = document.getElementById('wmText').value;
        const size = document.getElementById('wmSize').value;
        const opacity = document.getElementById('wmOpacity').value;
        const color = document.getElementById('wmColor').value;

        if (!text) return;

        ctx.font = `bold ${size}px Arial, sans-serif`;
        ctx.fillStyle = color;
        ctx.globalAlpha = opacity;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        
        // Draw diagonal watermark repeatedly across the image
        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(-Math.PI / 6);
        
        const spacing = Math.max(40, (parseInt(size) || 60) * 4);
        const diagonal = Math.sqrt(canvas.width * canvas.width + canvas.height * canvas.height);
        // Columns are at least one text width apart so that long text does not overlap itself
        const spacingX = Math.max(spacing, ctx.measureText(text).width + (parseInt(size) || 60));
        const cols = Math.ceil(diagonal / spacingX);
        const rows = Math.ceil(diagonal / spacing);
        // Tile outwards from the centre, so that even a small image gets a mark
        for (let col = -cols; col <= cols; col++) {
            for (let row = -rows; row <= rows; row++) {
                ctx.fillText(text, col * spacingX, row * spacing);
            }
        }
        
        ctx.restore();
        ctx.globalAlpha = 1.0;
    }

    function download() {
        const canvas = document.getElementById('wmCanvas');
        if (!canvas) {
            showToast('error', 'No image to download');
            return;
        }
        
        const link = document.createElement('a');
        link.download = 'watermarked_image_' + Date.now() + '.png';
        link.href = canvas.toDataURL('image/png');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast('success', 'Image downloaded successfully');
    }

    return { 
        render: render 
    };
})();

window.WatermarkToolController = WatermarkToolController;