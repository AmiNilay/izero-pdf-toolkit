/**
 * ZipHelpers - ZIP file creation and management
 */

const ZipHelpers = (function() {
    'use strict';

    /**
     * Create a ZIP file from blobs
     */
    async function createZip(files) {
        const zip = new JSZip();
        
        for (const file of files) {
            zip.file(file.filename, file.data);
        }
        
        return await zip.generateAsync({ 
            type: 'blob',
            compression: 'DEFLATE',
            compressionOptions: { level: 6 }
        });
    }

    // Public API
    return {
        createZip
    };

})();
