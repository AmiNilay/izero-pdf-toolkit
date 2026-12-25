/**
 * CanvasHelpers - Canvas manipulation utilities
 */

const CanvasHelpers = (function() {
    'use strict';

    /**
     * Create canvas from image
     */
    function imageToCanvas(image, width = null, height = null) {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        
        canvas.width = width || image.width;
        canvas.height = height || image.height;
        
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas;
    }

    /**
     * Resize image maintaining aspect ratio
     */
    function resizeImage(image, maxWidth, maxHeight, maintainAspect = true) {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        
        let width = image.width;
        let height = image.height;
        
        if (maintainAspect) {
            const ratio = Math.min(maxWidth / width, maxHeight / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
        } else {
            width = maxWidth;
            height = maxHeight;
        }
        
        canvas.width = width;
        canvas.height = height;
        
        // Use better quality for downscaling
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, 0, 0, width, height);
        
        return canvas;
    }

    /**
     * Crop image
     */
    function cropImage(image, x, y, width, height) {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        
        canvas.width = width;
        canvas.height = height;
        
        ctx.drawImage(image, x, y, width, height, 0, 0, width, height);
        return canvas;
    }

    /**
     * Rotate image
     */
    function rotateImage(image, degrees) {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        
        const radians = (degrees * Math.PI) / 180;
        const is90 = degrees % 90 === 0;
        
        if (is90 && (degrees % 180 !== 0)) {
            canvas.width = image.height;
            canvas.height = image.width;
        } else {
            canvas.width = image.width;
            canvas.height = image.height;
        }
        
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(radians);
        ctx.drawImage(image, -image.width / 2, -image.height / 2);
        
        return canvas;
    }

    // Public API
    return {
        imageToCanvas,
        resizeImage,
        cropImage,
        rotateImage
    };

})();
