/**
 * ToolCatalog - What each tool is called, what it does and which files it opens.
 * The tool page titles, the home search and the home drop zone all read from here.
 * (The cards on the home page are plain HTML in index.html, so they also work without this file.)
 *
 * takes: 'pdf' | 'image' | 'both'
 * types: file extensions, for image tools that open fewer or more formats than usual
 * many:  the tool can take several files at once (a number is an exact count)
 */

const ToolCatalog = (function() {
    'use strict';

    const IMAGE_TYPES = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];

    const TOOLS = {
        // Organize
        'merge': { group: 'org', name: 'Merge PDF', about: 'Combine several PDFs into one file. They join in the order you see here.', takes: 'pdf', many: true, words: 'combine join append together' },
        'split': { group: 'org', name: 'Split PDF', about: 'Cut one PDF into several files, by page ranges or every few pages.', takes: 'pdf', words: 'cut divide separate' },
        'extract-pages': { group: 'org', name: 'Extract Pages', about: 'Save the pages you pick. Each one becomes its own PDF.', takes: 'pdf', words: 'pull out save some pages split' },
        'organize-pdf': { group: 'org', name: 'Organize PDF', about: 'Put the pages in a new order, or take out the ones you don\'t need.', takes: 'pdf', words: 'reorder sort rearrange move duplicate delete' },
        'rotate': { group: 'org', name: 'Rotate PDF', about: 'Turn one page or all of them.', takes: 'pdf', words: 'turn landscape portrait sideways' },
        'remove-pages': { group: 'org', name: 'Remove Pages', about: 'Pick the pages you want gone and save the rest.', takes: 'pdf', words: 'delete drop pages' },

        // Convert
        'pdf-to-jpg': { group: 'con', name: 'PDF to JPG', about: 'Save each page of a PDF as an image.', takes: 'pdf', words: 'jpeg picture export pages convert' },
        'image-to-pdf': { group: 'con', name: 'Images to PDF', about: 'Put photos or scans in one PDF, one image per page.', takes: 'image', many: true, words: 'jpg to pdf png photo scan convert' },
        'pdf-to-docx': { group: 'con', name: 'PDF to Word', about: 'Get the text of a PDF as a Word document you can edit.', takes: 'pdf', words: 'docx doc microsoft editable convert' },
        'ocr-pdf': { group: 'con', name: 'Client-Side OCR', about: 'Read the text in a scan or a photo, then copy it or save it.', takes: 'both', types: ['png', 'jpg', 'jpeg', 'webp', 'bmp'], words: 'scan recognize text read copy' },
        'extract': { group: 'con', name: 'Extract Images', about: 'Save the pictures that are inside a PDF.', takes: 'pdf', words: 'photos pictures pull out' },

        // Shrink and print
        'compress': { group: 'shr', name: 'Compress PDF', about: 'Make a PDF smaller to send or store.', takes: 'pdf', words: 'shrink reduce smaller size kb mb email' },
        'grayscale-pdf': { group: 'shr', name: 'Grayscale PDF', about: 'Turn color pages gray, or pure black and white, to save toner.', takes: 'pdf', words: 'black white monochrome print toner ink' },
        'nup-pdf': { group: 'shr', name: 'N-Up Imposition', about: 'Fit 2, 4, 6 or 8 pages on one sheet of paper.', takes: 'pdf', words: 'pages per sheet handout print booklet' },
        'flatten-pdf': { group: 'shr', name: 'Flatten Forms', about: 'Turn form fields and notes into fixed content that can\'t be edited.', takes: 'pdf', words: 'form fields annotations freeze' },
        'batch-folder': { group: 'shr', name: 'Batch Folder', about: 'Run one operation on every file in a folder.', takes: null, words: 'bulk many files directory' },

        // Protect and review
        'sign-pdf': { group: 'pro', name: 'Sign PDF', about: 'Draw, type or upload your signature, then place it on the page.', takes: 'pdf', words: 'signature esign autograph' },
        'lock': { group: 'pro', name: 'Lock PDF', about: 'Add a password, so only people who have it can open the file.', takes: 'pdf', words: 'password protect encrypt secure' },
        'redact-pdf': { group: 'pro', name: 'Redact PDF', about: 'Black out sensitive text. What you cover is removed from the file, not just hidden.', takes: 'pdf', words: 'black out hide censor sensitive' },
        'compare-pdf': { group: 'pro', name: 'Compare PDF', about: 'See what changed between two versions of a document.', takes: 'pdf', many: 2, words: 'difference diff changes contract' },
        'metadata-scrubber': { group: 'pro', name: 'Scrub Metadata', about: 'See and remove the author, GPS and camera details hidden in a file.', takes: 'both', types: ['png', 'jpg', 'jpeg', 'webp'], words: 'exif gps author privacy location clean' },

        // Images
        'remove-bg': { group: 'img', name: 'Remove Background', about: 'Cut out signatures and logos on a plain background.', takes: 'image', types: ['png', 'jpg', 'jpeg', 'webp', 'bmp'], words: 'transparent cutout png signature logo' },
        'resize': { group: 'img', name: 'Resize Image', about: 'Set an exact width and height, or scale by percent.', takes: 'image', words: 'scale dimensions pixels smaller bigger' },
        'crop': { group: 'img', name: 'Crop Image', about: 'Drag over the part you want to keep.', takes: 'image', words: 'cut trim area' },
        'compress-image': { group: 'img', name: 'Compress Image', about: 'Make an image file smaller, by quality or to a target size.', takes: 'image', words: 'shrink reduce kb size jpg' },
        'image-converter': { group: 'img', name: 'Convert Image', about: 'Switch images to JPG, PNG, WebP, BMP or ICO.', takes: 'image', many: true, types: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg', 'avif', 'ico'], words: 'format jpeg png webp bmp ico favicon svg avif' },
        'rotate-image': { group: 'img', name: 'Rotate Image', about: 'Turn an image in quarter turns, or flip it.', takes: 'image', words: 'turn flip mirror' },
        'watermark': { group: 'img', name: 'Watermark Image', about: 'Add your text over an image.', takes: 'image', words: 'stamp text copyright' },
        'photo-resizer': { group: 'img', name: 'Photo Resizer', about: 'Preset sizes for ID photos, social media and print.', takes: 'image', words: 'passport visa id social instagram print kb' },
        'image-editor': { group: 'img', name: 'Image Editor', about: 'Crop to a circle, round the corners, rotate, flip and add text.', takes: 'image', words: 'circle square round corners avatar profile' }
    };

    // Order in which the home drop zone offers tools
    const PDF_ORDER = ['compress', 'merge', 'split', 'sign-pdf', 'pdf-to-jpg', 'lock', 'organize-pdf', 'pdf-to-docx', 'extract-pages', 'remove-pages', 'rotate', 'redact-pdf', 'compare-pdf', 'metadata-scrubber', 'ocr-pdf', 'extract', 'grayscale-pdf', 'nup-pdf', 'flatten-pdf'];
    const IMAGE_ORDER = ['image-to-pdf', 'compress-image', 'resize', 'image-converter', 'crop', 'remove-bg', 'photo-resizer', 'image-editor', 'rotate-image', 'watermark', 'metadata-scrubber', 'ocr-pdf'];

    function extensionOf(file) {
        const byType = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' };
        const own = Object.prototype.hasOwnProperty.call(byType, file.type) && byType[file.type];
        if (own) return own;
        const parts = file.name.split('.');
        return parts.length > 1 ? parts.pop().toLowerCase() : '';
    }

    /** 'pdf', 'image' or null for a file no tool opens */
    function kindOf(file) {
        const ext = extensionOf(file);
        if (ext === 'pdf') return 'pdf';
        return IMAGE_TYPES.concat(['svg', 'avif', 'ico']).includes(ext) ? 'image' : null;
    }

    /** The tools that can open exactly these files (all PDFs or all images), most used first */
    function toolsFor(files) {
        const kind = files.length ? kindOf(files[0]) : null;
        if (!kind || files.some(function(f) { return kindOf(f) !== kind; })) return [];
        return (kind === 'pdf' ? PDF_ORDER : IMAGE_ORDER).filter(function(id) {
            const tool = TOOLS[id];
            if (files.length > 1 && tool.many !== true && tool.many !== files.length) return false;
            if (kind === 'pdf') return true;
            const types = tool.types || IMAGE_TYPES;
            return files.every(function(f) { return types.includes(extensionOf(f)); });
        });
    }

    return {
        tools: TOOLS,
        get: function(id) { return Object.prototype.hasOwnProperty.call(TOOLS, id) ? TOOLS[id] : null; },
        kindOf: kindOf,
        extensionOf: extensionOf,
        toolsFor: toolsFor
    };
})();

window.ToolCatalog = ToolCatalog;
