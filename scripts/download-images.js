/**
 * Menyudagi rasmlarni (imageSource havolalaridan) public/images/ papkasiga yuklab oladi
 * va data/menu.json dagi `image` maydonini mahalliy yo'lga o'zgartiradi.
 *
 * Ishlatish (internet kerak):   npm run images
 * - Yuklab bo'lmagan rasm uchun hozirgi (SVG) rasm qoladi.
 * - Qayta ishga tushirsa, allaqachon yuklanganlarni o'tkazib yuboradi.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const menuPath = path.join(root, 'data', 'menu.json');
const imgDir = path.join(root, 'public', 'images');
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };

async function download(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60000);
    try {
        const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (menu image downloader)' } });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const ext = EXT[type];
        if (!ext) throw new Error('rasm emas (' + (type || 'noma\'lum tur') + ')');
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 2000) throw new Error('fayl juda kichik');
        return { buf, ext };
    } finally { clearTimeout(timer); }
}

(async () => {
    fs.mkdirSync(imgDir, { recursive: true });
    const menu = JSON.parse(fs.readFileSync(menuPath, 'utf8'));
    let ok = 0, skipped = 0, failed = 0;

    for (const [cat, items] of Object.entries(menu.items)) {
        for (const item of items) {
            const exists = fs.readdirSync(imgDir).find(f => f.startsWith(item.id + '.') && !f.endsWith('.svg'));
            if (exists) { item.image = '/images/' + exists; skipped++; continue; }
            if (!item.imageSource || !/^https?:\/\//.test(item.imageSource)) { skipped++; continue; }
            try {
                const { buf, ext } = await download(item.imageSource);
                const file = `${item.id}.${ext}`;
                fs.writeFileSync(path.join(imgDir, file), buf);
                item.image = '/images/' + file;
                console.log('✅', item.title, '->', file);
                ok++;
            } catch (e) {
                console.log('❌', item.title, '-', e.message, '(SVG rasm qoldi)');
                failed++;
            }
        }
    }
    fs.writeFileSync(menuPath, JSON.stringify(menu, null, 2), 'utf8');
    console.log(`\nTayyor: ${ok} ta yuklandi, ${skipped} ta o'tkazildi, ${failed} ta yuklanmadi.`);
    if (failed) console.log('Yuklanmaganlar uchun foto faylini public/images/ ga tashlab, admin panelda yo\'lini yozing.');
})();
