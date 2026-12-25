// Image Editor: shapes and the saved picture
const test = require('node:test');
const assert = require('node:assert/strict');
const { useSite } = require('./helpers');

const open = useSite();

test('circle crop: only the round picture, with transparent corners and no ring', async () => {
    const page = await open('/?tool=image-editor');
    const result = await page.evaluate(async () => {
        let link;
        HTMLAnchorElement.prototype.click = function () { link = { name: this.download, href: this.href }; };
        const orange = [240, 120, 20];
        const picture = await T.image(300, 200, 'image/png', (ctx, width, height) => {
            ctx.fillStyle = `rgb(${orange})`;
            ctx.fillRect(0, 0, width, height);
        });
        T.choose('editorFileInput', T.file(picture, 'plain.png', 'image/png'));
        await T.until(() => !document.getElementById('downloadEditorBtn').disabled, 'the picture');
        document.getElementById('cropCircleBtn').click();
        document.getElementById('downloadEditorBtn').click();

        const image = new Image();
        image.src = link.href;
        await image.decode();
        const { width, height } = image;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const { data } = ctx.getImageData(0, 0, width, height);
        const alpha = (x, y) => data[(y * width + x) * 4 + 3];
        let foreign = 0, soft = 0;
        for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] > 0 && data[i + 3] < 255) soft++;
            // Colours of nearly transparent pixels are rounded too much to compare
            if (data[i + 3] > 40 && orange.some((value, c) => Math.abs(data[i + c] - value) > 8)) foreign++;
        }
        return {
            name: link.name, type: link.href.slice(0, 15), width, height, foreign, smooth: soft > 0,
            corners: [alpha(0, 0), alpha(width - 1, 0), alpha(0, height - 1), alpha(width - 1, height - 1)],
            reachesEdges: [alpha(0, 100), alpha(width - 1, 100), alpha(100, 0), alpha(100, height - 1)].every(value => value > 200)
        };
    });
    assert.deepEqual(result, {
        name: 'plain_edited.png', type: 'data:image/png;', width: 200, height: 200, foreign: 0, smooth: true,
        corners: [0, 0, 0, 0], reachesEdges: true
    });
    assert.deepEqual(page.errors, []);
});
