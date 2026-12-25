/**
 * DownloadHelpers - Download utilities
 */

const DownloadHelpers = (function() {
    'use strict';

    /**
     * Download a single blob
     */
    function downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        FileHelpers.downloadFile(url, filename);
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    /**
     * Trigger download of multiple files sequentially
     */
    async function downloadMultiple(files, delay = 500) {
        for (const file of files) {
            downloadBlob(file.blob, file.filename);
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }

    // Public API
    return {
        downloadBlob,
        downloadMultiple
    };

})();
