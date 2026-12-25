/**
 * CropEngine - Image cropping engine with interactive preview
 */

const CropEngine = (function() {
    'use strict';

    // The canvas backing store always has the size of the source image, so every
    // coordinate below is a whole source pixel however CSS scales the preview.
    let cropState = {
        image: null,
        canvas: null,
        ctx: null,
        cropRect: null,
        aspectRatio: null,
        showGrid: true,
        drag: null,
        onChange: null
    };

    /**
     * Initialize crop tool
     * @param {Function} onChange - called with the selection (or null) whenever it changes
     */
    function initCrop(canvas, image, onChange) {
        cropState.image = image;
        cropState.canvas = canvas;
        cropState.ctx = canvas.getContext('2d');
        cropState.onChange = onChange || null;
        cropState.aspectRatio = null;
        
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.style.maxWidth = '100%';
        canvas.style.height = 'auto';
        canvas.style.touchAction = 'none';
        
        setupEventListeners(canvas);
        resetCrop();
        
        return {
            canvas,
            width: image.width,
            height: image.height
        };
    }

    /**
     * Set up event listeners for cropping (pointer events cover mouse, touch and pen)
     */
    function setupEventListeners(canvas) {
        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerup', onPointerUp);
        canvas.addEventListener('pointercancel', onPointerUp);
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    /**
     * Source pixels per CSS pixel of the preview
     */
    function getScale() {
        const { canvas } = cropState;
        return canvas.clientWidth ? canvas.width / canvas.clientWidth : 1;
    }

    /**
     * Pointer position in source pixels, clamped to the image
     */
    function getPoint(e) {
        const { canvas } = cropState;
        const rect = canvas.getBoundingClientRect();
        const x = (e.clientX - rect.left - canvas.clientLeft) * canvas.width / canvas.clientWidth;
        const y = (e.clientY - rect.top - canvas.clientTop) * canvas.height / canvas.clientHeight;
        return {
            x: clamp(Math.round(x), 0, canvas.width),
            y: clamp(Math.round(y), 0, canvas.height)
        };
    }

    /**
     * Pointer events
     */
    function onPointerDown(e) {
        if (e.button !== 0 || cropState.drag) return;
        
        const point = getPoint(e);
        let anchor = point;
        
        // Grabbing a corner handle resizes from the opposite corner
        const r = cropState.cropRect;
        if (r) {
            const reach = (e.pointerType === 'touch' ? 22 : 10) * getScale();
            const right = Math.abs(point.x - r.x - r.width) <= Math.abs(point.x - r.x);
            const bottom = Math.abs(point.y - r.y - r.height) <= Math.abs(point.y - r.y);
            const cornerX = right ? r.x + r.width : r.x;
            const cornerY = bottom ? r.y + r.height : r.y;
            if (Math.abs(point.x - cornerX) <= reach && Math.abs(point.y - cornerY) <= reach) {
                anchor = {
                    x: right ? r.x : r.x + r.width,
                    y: bottom ? r.y : r.y + r.height
                };
            }
        }
        
        cropState.drag = { id: e.pointerId, anchor, startX: e.clientX, startY: e.clientY, moved: false };
        cropState.canvas.setPointerCapture(e.pointerId);
    }

    function onPointerMove(e) {
        const drag = cropState.drag;
        if (!drag || e.pointerId !== drag.id) return;
        
        // A plain click or tap keeps the current selection
        if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 3) return;
        drag.moved = true;
        
        setCropRect(rectFromPoints(drag.anchor, getPoint(e)));
    }

    function onPointerUp(e) {
        if (cropState.drag && e.pointerId === cropState.drag.id) {
            cropState.drag = null;
        }
    }

    /**
     * Selection from a fixed anchor to a point, honouring the aspect lock and the image edges
     */
    function rectFromPoints(anchor, point) {
        const { canvas } = cropState;
        // Grow away from the edge when the anchor sits on it
        const right = anchor.x === 0 || (point.x >= anchor.x && anchor.x < canvas.width);
        const bottom = anchor.y === 0 || (point.y >= anchor.y && anchor.y < canvas.height);
        const size = fitSize(
            Math.abs(point.x - anchor.x),
            Math.abs(point.y - anchor.y),
            right ? canvas.width - anchor.x : anchor.x,
            bottom ? canvas.height - anchor.y : anchor.y
        );
        return {
            x: right ? anchor.x : anchor.x - size.width,
            y: bottom ? anchor.y : anchor.y - size.height,
            width: size.width,
            height: size.height
        };
    }

    /**
     * Fit a size into the available room; with the aspect lock on, the larger side leads
     */
    function fitSize(width, height, maxWidth, maxHeight) {
        const ratio = cropState.aspectRatio;
        if (ratio) {
            width = Math.min(Math.max(width, height * ratio), maxWidth, maxHeight * ratio);
            height = width / ratio;
        }
        return {
            width: clamp(Math.round(width), 1, maxWidth),
            height: clamp(Math.round(height), 1, maxHeight)
        };
    }

    function setCropRect(rect) {
        cropState.cropRect = rect;
        draw();
        updateCropInfo();
        if (cropState.onChange) cropState.onChange(rect);
    }

    /**
     * Draw the image and crop selection
     */
    function draw() {
        const { ctx, canvas, cropRect } = cropState;
        
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(cropState.image, 0, 0);
        if (!cropRect) return;
        
        const { x, y, width, height } = cropRect;
        const scale = getScale(); // keeps lines, handles and text readable on large images
        
        // Semi-transparent overlay
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.fillRect(0, 0, canvas.width, y);
        ctx.fillRect(0, y + height, canvas.width, canvas.height - y - height);
        ctx.fillRect(0, y, x, height);
        ctx.fillRect(x + width, y, canvas.width - x - width, height);
        
        // Grid (thirds)
        if (cropState.showGrid) {
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
            ctx.lineWidth = scale;
            ctx.beginPath();
            for (let i = 1; i < 3; i++) {
                ctx.moveTo(x + width * i / 3, y);
                ctx.lineTo(x + width * i / 3, y + height);
                ctx.moveTo(x, y + height * i / 3);
                ctx.lineTo(x + width, y + height * i / 3);
            }
            ctx.stroke();
        }
        
        // Border
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2 * scale;
        ctx.setLineDash([5 * scale, 5 * scale]);
        ctx.strokeRect(x, y, width, height);
        ctx.setLineDash([]);
        
        // Corner handles
        const handleSize = 8 * scale;
        ctx.fillStyle = '#fff';
        const corners = [
            [x, y], [x + width, y],
            [x, y + height], [x + width, y + height]
        ];
        for (const [cx, cy] of corners) {
            ctx.fillRect(cx - handleSize/2, cy - handleSize/2, handleSize, handleSize);
        }
        
        // Dimensions display
        ctx.font = `${14 * scale}px sans-serif`;
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 4;
        ctx.fillText(`${width} × ${height}`, x + 10 * scale, y > 26 * scale ? y - 10 * scale : y + 22 * scale);
        ctx.shadowBlur = 0;
    }

    /**
     * Update crop info display
     */
    function updateCropInfo() {
        const infoEl = document.getElementById('cropInfo');
        if (!infoEl) return;
        if (!cropState.cropRect) {
            infoEl.textContent = 'Click and drag on the image to select the crop area.';
            return;
        }
        const { x, y, width, height } = cropState.cropRect;
        infoEl.innerHTML = `
            <strong>Crop Selection:</strong><br>
            X: ${x}px &nbsp;|&nbsp; Y: ${y}px<br>
            Width: ${width}px &nbsp;|&nbsp; Height: ${height}px<br>
            Aspect Ratio: ${(width/height).toFixed(2)}
        `;
    }

    /**
     * Execute crop
     */
    function executeCrop() {
        if (!cropState.cropRect) {
            throw new Error('No crop selection made');
        }
        
        const { x, y, width, height } = cropState.cropRect;
        return CanvasHelpers.cropImage(cropState.image, x, y, width, height);
    }

    /**
     * Reset crop
     */
    function resetCrop() {
        cropState.drag = null;
        setCropRect(null);
    }

    /**
     * Get crop coordinates
     */
    function getCropCoordinates() {
        return cropState.cropRect;
    }

    /**
     * Set crop from coordinates, clamped to the image.
     * With the aspect lock on, height follows width (or width follows height if heightLeads).
     */
    function setCropFromCoordinates(x, y, width, height, heightLeads) {
        const { canvas, aspectRatio } = cropState;
        x = clamp(Math.round(x), 0, canvas.width - 1);
        y = clamp(Math.round(y), 0, canvas.height - 1);
        if (aspectRatio) {
            if (heightLeads) width = 0;
            else height = 0;
        }
        setCropRect(Object.assign({ x, y }, fitSize(width, height, canvas.width - x, canvas.height - y)));
    }

    /**
     * Lock the aspect ratio to the current selection (or to the image if nothing is selected)
     */
    function setAspectLock(locked) {
        const { width, height } = cropState.cropRect || cropState.canvas;
        cropState.aspectRatio = locked ? width / height : null;
    }

    /**
     * Show or hide the grid inside the selection
     */
    function setGridVisible(visible) {
        cropState.showGrid = visible;
        if (cropState.image) draw();
    }

    // Public API
    return {
        initCrop,
        executeCrop,
        resetCrop,
        getCropCoordinates,
        setCropFromCoordinates,
        setAspectLock,
        setGridVisible
    };

})();

// Make CropEngine globally available
window.CropEngine = CropEngine;