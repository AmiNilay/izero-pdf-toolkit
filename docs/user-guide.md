# iZeroPDF User Guide

iZeroPDF has 30 PDF and image tools. They all run in your browser. Your files are never uploaded.

## Getting Started

### Open a tool
- Pick a tool on the home page, or type in the search box there.
- Or drop files on the home page. You then see the tools that can open them.
- On a tool page, click the upload area or drop a file on the page.

Files and preview are on the left, options are on the right. On a phone they are below each other. The button in the header switches between light and dark.

If you change a file or a setting after you made a result, make it again. The old result is not offered any more.

### Use it offline
On your first visit the site asks if it may save a copy of itself on your device. If you accept, the tools also open without internet. If you decline, everything still works while you are online. Your browser may also offer to install the site as an app.

OCR downloads its text reader and a language file the first time, so use it once while you are online.

### PDFs with a password
- A PDF that needs a password to open cannot be used in any tool. Save a copy without the password first.
- A PDF that opens without a password but limits printing or copying does work. The new file no longer has those limits, and the site tells you so.

---

## Organize Pages

### Merge PDF
Combine two or more PDFs into one file.
- Drag the files, or use the arrows, to change their order.
- **Page size**: keep original sizes, match the first PDF, or use A4, Letter, Legal or A3. Pages are scaled without distortion.
- **Add page numbers**: choose one of six positions.
- Bookmarks are kept, and form fields can still be filled in.
- **Limits**: a digital signature is no longer valid after merging. If two files use the same field names, the fields of one are renamed and no longer calculate by themselves. The result tells you when this happens.

### Split PDF
Cut one PDF into several files.
- **By page ranges**: `1-3, 5, 8-` gives three files. `8-` means page 8 to the end.
- **Every few pages**: files of equal length. The last one can be shorter.
- **Pull out pages**: one file for each page.
- **Cut before pages**: a new file starts at each page you list.
- Download the files one by one or as a ZIP.

### Extract Pages
The "Pull out pages" option of Split as its own tool. Type the pages you want, like `1-3, 5, 8-`. Each page becomes its own PDF.

### Organize PDF
Drag pages to a new place or use the arrows under them. The cross deletes a page. You can also repeat the last page, reverse all pages or reset the order. Choose **Apply changes**, then download.

### Rotate PDF
Turn all pages, or only some, 90° right, 90° left or 180°. Type pages as `1,3,5-8`. The buttons under a page turn only that page. Choose **Create rotated PDF** when the preview is right.

### Remove Pages
Click the pages you don't need, then choose **Remove selected pages**. **Swap selection** turns the choice around. You cannot remove every page.

---

## Convert and Extract

### PDF to JPG
Save each page as a JPG at 72, 150 or 300 DPI. A higher number is sharper and gives larger files. Download the pages one by one, or the selected ones as a ZIP. A very large page can be too big for 300 DPI. Choose a lower number then.

### Images to PDF
Put JPG, PNG, WebP, BMP or GIF images in one PDF, one per page, in the order you added them.
- **Page size**: A4, Letter, Legal, A3 or A5, portrait or landscape.
- **Image fit**: Contain shows the whole image, Cover fills the page and may cut the edges, Fill stretches the image.

### PDF to Word
Get the text of a PDF as a .docx file. Large text becomes a heading.
- **Limits**: only text is converted. Pictures, tables, columns and fonts are not, and each line becomes its own paragraph. A scan has no text to convert, so use OCR for it.

### Client-Side OCR
Read the text in a scanned PDF or a photo, then copy it or save it as TXT.
- **Languages**: English, Spanish, French, German, Italian and Portuguese.
- **Limits**: it reads one PDF page at a time. The result is plain text, not a searchable PDF. Check it, because blurry or handwritten text is often read wrong.

### Extract Images
Save the pictures inside a PDF as PNG, JPEG or WebP. You can skip small ones, such as icons.
- **Limits**: pictures are saved again in the format you choose, they are not the original files. Drawings made of lines and shapes are not pictures and are not found.

---

## Shrink and Print

### Compress PDF
- **Quality**: Lossless changes only the file structure. Balanced and Maximum also make the pictures smaller (150 and 96 DPI). Text stays text.
- **File size**: choose a size, or type your own. The tool looks for the best quality that fits.
- **Limits**: files up to 100 MB. Some PDFs cannot get much smaller. If a target size can only be met by turning every page into a picture, text can no longer be selected. The result tells you this, and also when the target cannot be reached.
- Compressing makes a digital signature invalid. The tool warns you before you start.

### Grayscale PDF
Turn pages gray, or pure black and white with a threshold you set.
- **Limits**: every page becomes a picture. Text can no longer be selected, links and form fields stop working, and the file can get larger.

### N-Up Imposition
Put 2, 4, 6 or 8 pages on each A4, Letter or Legal sheet, in portrait or landscape, with a thin line around each page if you like. Pages stay in reading order, so this does not make a folded booklet. Links on the sheets cannot be clicked.

### Flatten Forms
Turn filled-in form fields, stamps and comments into fixed page content. Links keep working.
- **Limits**: this cannot be undone. The text of pop-up comments and files attached to a page are removed, and a digital signature becomes only a picture. The tool lists what was lost.

### Batch Folder
Run one operation on every file in a folder: remove metadata, make PDFs gray, flatten PDFs, or save images as WebP.
- It opens PDF, JPG, PNG, WebP, BMP and AVIF. Other files are skipped and listed.
- If the browser can write to the folder, new files go into a subfolder named `iZero_Optimized`. Otherwise you get a ZIP. Your original files are not changed.
- Photos cleaned of metadata are saved as PNG here, which can be larger.

---

## Protect and Review

### Sign PDF
Draw, type or upload a signature, then place it on any page. Drag it to move it and drag its corner to resize it. Add as many as you need.
- With the keyboard: arrow keys move a selected signature, `+` and `-` resize it, `Delete` removes it. Hold `Shift` with the arrows for small steps.
- **Limits**: this adds a picture of your signature. It is not a certificate-based digital signature.

### Lock PDF
Add a password with 128-bit or 256-bit AES encryption.
- The password needs at least 4 characters. A longer one is much safer. With 256-bit, use only unaccented English letters, numbers and symbols.
- Choose if others may print, copy text, edit pages, or comment and fill in forms.
- Set a second password if you want to change these permissions later. If you leave it empty, they cannot be lifted, so keep the original file.
- **Limits**: PDF apps follow the permissions by choice. Only the password to open protects the content. Nobody can recover a lost password.

### Redact PDF
Drag boxes over anything private, on as many pages as you need. What you cover is removed from the file.
- **Limits**: every marked page becomes a picture, so its text, links and form fields stop working. Bookmarks, document info, attached files and scripts are removed from the whole file, and digital signatures become invalid.
- Only the areas you cover are removed. Look for the same details on other pages, and check the result before you share it.

### Compare PDF
Open two versions of a document to see them side by side with a picture of the differences. Red is only in the original, green is only in the revised file. You can save the picture of a page.
- **Limits**: page 1 is compared with page 1, page 2 with page 2, and so on, by how they look. If text moved down or a page was added, everything after it is marked as changed.

### Scrub Metadata
See and remove hidden details.
- **PDF**: removes title, author, dates, XMP metadata, and EXIF and GPS data in its photos. You can also save it with your own title and author. Page content, form entries, attached files, and names on comments and signatures stay.
- **Photo** (JPG, PNG, WebP): the picture is saved again without EXIF and GPS data, as JPG or PNG.

---

## Images

Unless noted, these tools open JPG, PNG, WebP, BMP and GIF. Only the first frame of an animated GIF is used.

### Remove Background
Makes one color transparent: white, black or one you pick. **Tolerance** sets how many close shades go with it. Saves a PNG.
- **Limits**: it works by color and does not recognize people or objects. It is made for signatures and logos on a plain background. Parts of the subject in the same color can disappear too.

### Resize Image
Type a width and height, or scale from 10% to 200%. Use **Smooth** for photos and **Nearest** for pixel art. Making an image larger does not add detail. Saves a PNG.

### Crop Image
Drag over the part you want, or type exact numbers. You can lock the aspect ratio and show a grid. Saves a PNG.

### Compress Image
Set a quality, or a largest file size. You can also set a largest width and height. If a small target needs it, the image gets fewer pixels. The result tells you when the target cannot be reached.

### Convert Image
Switch one or more images to JPG, PNG, WebP, BMP or ICO. It also opens SVG, AVIF and ICO.
- JPG and BMP have no transparency, so clear areas become white. ICO files are at most 256 pixels.
- HEIC photos and TIFF files open only if your browser can show them. Chrome cannot.

### Rotate Image
Turn an image in quarter turns, or flip it. Saves a PNG.

### Watermark Image
Repeat your text diagonally over the image. Set the text, size, opacity and color. Saves a PNG.

### Photo Resizer
Preset sizes for ID photos, signatures, social media, shops, ads, print and web, or your own size. Some ID presets also have a file size limit, and the tool keeps to it if it can. Fill the size and cut the edges, or show the whole photo with white borders.
- Rules for ID photos change. Check the current ones before you send a photo.

### Image Editor
Crop to a circle, square or rounded corners, turn, flip, and add a text watermark in one of seven positions. Saves a PNG.

---

## Problems

**Which browser should I use?** The site is tested in Chrome. Other up-to-date browsers should work, but we have not tested them.

**It is slow or stops.** Files are processed in the memory of your device. We suggest files up to 100 MB. Close other tabs, or split a large PDF first.

**A picture is not extracted.** Lower the "Skip pictures smaller than" setting. It may also be a drawing, not a picture.

**Something else?** [Open an issue on GitHub](https://github.com/AmiNilay/izero-pdf-toolkit/issues).

What changed in each version is in the [changelog](changelog.md).
