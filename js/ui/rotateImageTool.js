/**
 * Rotate Image Tool - UI Controller
 */
const RotateImageToolController = (function() {
    'use strict';
    
    let currentImage = null;
    let currentRotation = 0;
    let flipH = 1;
    let flipV = 1;
    let originalImage = null;

    function render() {
        const container = document.getElementById('toolContent');
        if (!container) return;
        currentImage = null;

        container.innerHTML = `
            <div class="tool-page">
                <div class="upload-area" id="rotateImgUploadArea">
                    <input type="file" id="rotateImgFileInput" accept="image/*" aria-hidden="true" tabindex="-1">
                    <p class="upload-hint">Opens JPG, PNG, WebP, BMP and GIF</p>
                </div>

                <div id="rotateImgInfo" class="file-info" style="display: none;">
                    <span id="rotateImgFileDetails"></span>
                </div>

                <div class="canvas-container checker" id="rotateImgCanvasContainer" style="display: none;">
                    <canvas id="rotateImgCanvas"></canvas>
                </div>

                <div class="settings-group" id="rotateImgControls">
                    <div class="editor-buttons">
                        <button type="button" class="btn btn-secondary btn-sm" id="rotateLeftBtn"><span class="material-symbols-outlined" aria-hidden="true">rotate_left</span> Turn left</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="rotateRightBtn"><span class="material-symbols-outlined" aria-hidden="true">rotate_right</span> Turn right</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="flipHBtn"><span class="material-symbols-outlined" aria-hidden="true">flip</span> Flip sideways</button>
                        <button type="button" class="btn btn-secondary btn-sm flip-v" id="flipVBtn"><span class="material-symbols-outlined" aria-hidden="true">flip</span> Flip over</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="resetRotateBtn"><span class="material-symbols-outlined" aria-hidden="true">refresh</span> Start over</button>
                    </div>
                </div>

                <div class="result-actions" id="rotateImgActions">
                    <button type="button" class="btn btn-primary main-action" id="downloadRotateImgBtn" disabled><span class="material-symbols-outlined" aria-hidden="true">download</span> Download image</button>
                </div>
            </div>
        `;

        attachEvents();
    }

    function attachEvents() {
        const fileInput = document.getElementById('rotateImgFileInput');
        const uploadArea = document.getElementById('rotateImgUploadArea');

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

        document.getElementById('rotateLeftBtn').addEventListener('click', function() {
            currentRotation = (currentRotation - 90) % 360;
            draw();
        });

        document.getElementById('rotateRightBtn').addEventListener('click', function() {
            currentRotation = (currentRotation + 90) % 360;
            draw();
        });

        document.getElementById('flipHBtn').addEventListener('click', function() {
            flip(true);
        });

        document.getElementById('flipVBtn').addEventListener('click', function() {
            flip(false);
        });

        document.getElementById('resetRotateBtn').addEventListener('click', function() {
            currentRotation = 0;
            flipH = 1;
            flipV = 1;
            draw();
            if (currentImage) showToast('info', 'Rotation reset');
        });

        document.getElementById('downloadRotateImgBtn').addEventListener('click', download);
    }

    /**
     * Flip as seen on screen: the flip is drawn before the rotation, so the axes swap on a quarter turn
     */
    function flip(horizontal) {
        if (Math.abs(currentRotation) % 180 === 90) horizontal = !horizontal;
        if (horizontal) {
            flipH *= -1;
        } else {
            flipV *= -1;
        }
        draw();
    }

    function loadImage(file) {
        if (!file) return;
        
        const reader = new FileReader();
        reader.onload = function(e) {
            const img = new Image();
            img.onload = function() {
                currentImage = img;
                originalImage = img;
                currentRotation = 0;
                flipH = 1;
                flipV = 1;
                
                // Show UI elements
                document.getElementById('rotateImgCanvasContainer').style.display = 'block';
                document.getElementById('downloadRotateImgBtn').disabled = false;
                
                // Show file info
                const infoDiv = document.getElementById('rotateImgInfo');
                const details = document.getElementById('rotateImgFileDetails');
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
        const canvas = document.getElementById('rotateImgCanvas');
        const ctx = canvas.getContext('2d');
        
        if (!currentImage) return;

        // Calculate canvas dimensions based on rotation
        const isVertical = Math.abs(currentRotation) % 180 === 90;
        
        if (isVertical) {
            canvas.width = currentImage.height;
            canvas.height = currentImage.width;
        } else {
            canvas.width = currentImage.width;
            canvas.height = currentImage.height;
        }

        // Clear canvas
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        // Save context state
        ctx.save();
        
        // Move to center
        ctx.translate(canvas.width / 2, canvas.height / 2);
        
        // Rotate
        ctx.rotate(currentRotation * Math.PI / 180);
        
        // Flip
        ctx.scale(flipH, flipV);
        
        // Draw image centered
        ctx.drawImage(
            currentImage, 
            -currentImage.width / 2, 
            -currentImage.height / 2
        );
        
        // Restore context
        ctx.restore();
    }

    function download() {
        const canvas = document.getElementById('rotateImgCanvas');
        if (!canvas) {
            showToast('error', 'No image to download');
            return;
        }
        
        const link = document.createElement('a');
        link.download = 'rotated_image_' + Date.now() + '.png';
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

window.RotateImageToolController = RotateImageToolController;