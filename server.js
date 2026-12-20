/**
 * Caffendi Menu Server
 * Kafe menusi va onlayn buyurtma: buyurtmalar faqat admin panelga tushadi.
 *
 * O'rnatish uchun:
 * 1. Terminalda yozing: npm install
 * 2. .env faylida ADMIN_PASSWORD ni belgilang (zaxira parol; panelda o'zgartirilgan parol
 *    data/settings.json yoki KV da xesh ko'rinishida saqlanadi)
 * 3. Serverni ishga tushiring: node server.js
 */

require('dotenv').config();

const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const crypto = require('crypto');

const app = express();
app.set('trust proxy', true); // Vercel / reverse proxy ortida haqiqiy IP olish uchun

// Oddiy xotira ichidagi limiter (spam va parol tanlashdan himoya)
const rateBuckets = new Map();
function rateLimit(key, max, windowMs) {
    const now = Date.now();
    const list = (rateBuckets.get(key) || []).filter(t => now - t < windowMs);
    if (list.length >= max) { rateBuckets.set(key, list); return false; }
    list.push(now);
    rateBuckets.set(key, list);
    if (rateBuckets.size > 5000) rateBuckets.clear();
    return true;
}

// Request logging middleware (helps debug Vercel issues)
app.use((req, res, next) => {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] ${req.method} ${req.url} - IP: ${req.ip || req.connection.remoteAddress || 'unknown'}`);
    next();
});

// Security headers (must be first)
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self' 'unsafe-inline' 'unsafe-eval' https: data:; img-src 'self' https: data:; connect-src 'self' https:;");
    next();
});

// Prevent caching of admin panel (sensitive data, always fresh)
app.use((req, res, next) => {
    if (req.url.startsWith('/admin') || req.url.startsWith('/api/admin')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next();
});

// CORS
app.use(cors());
app.use(express.json());

// CORS headers middleware
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    // Authorization (Bearer token) va Content-Type admin so'rovlari uchun majburiy.
    // Aks holda brauzer CORS preflight (OPTIONS) da ulardan foydalanishga ruxsat bermaydi
    // va DELETE/POST/PUT so'rovlari (masalan, buyurtmani o'chirish) bloklanadi.
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
    }
    next();
});

// MIME type middleware for PWA files
app.use((req, res, next) => {
    if (req.url.endsWith('.webmanifest')) {
        res.setHeader('Content-Type', 'application/manifest+json');
    } else if (req.url.endsWith('.js') && !req.url.includes('node_modules')) {
        res.setHeader('Content-Type', 'application/javascript');
    } else if (req.url.endsWith('.css')) {
        res.setHeader('Content-Type', 'text/css');
    }
    next();
});

// ============================================
// MA'LUMOTLARNI YUKLASH (Vercel KV + fayl fallback)
// ============================================
const storage = require('./storage');
const { slugifyCategoryName, syncCategoryIds } = require('./menu-utils');
const phoneUtil = require('./phone');

// ---- Menu ma'lumotlarini izchil holatga keltirish ----
// Narx matni (price) mijoz ko'radigan asosiy qiymat. Undan priceValue va og'irlik narxi (pricePerGram)
// hosil qilinadi — shunda admin narxni o'zgartirsa ham, sayt ko'rsatgan narx va hisoblangan narx bir xil bo'ladi.
// (Ilgari "Jiz" narxi 280,000 ko'rinib, hisob 260 so'm/gramm bo'yicha ketardi.)
function parseMenuPrice(v) {
    if (typeof v === 'number') return Math.round(v) || 0;
    return parseInt(String(v === undefined || v === null ? '' : v).replace(/[^\d]/g, ''), 10) || 0;
}

function normalizeMenuItem(item) {
    if (!item || typeof item !== 'object') return item;
    const pv = parseMenuPrice(item.price);
    if (pv > 0) item.priceValue = pv;

    const validSizes = item.sizes && typeof item.sizes === 'object'
        ? Object.keys(item.sizes).filter(k => item.sizes[k] && Number(item.sizes[k].price) > 0)
        : [];
    // Hajm belgilangan, lekin hajmlar yo'q — sinuvchi holat (masalan "Sok Viko"), hajm o'chiriladi
    if (item.hasSizes && validSizes.length === 0) item.hasSizes = false;
    // Hajm va og'irlik bir vaqtda bo'lmaydi
    if (item.hasSizes && item.hasWeight) item.hasWeight = false;

    if (item.hasWeight) {
        item.baseWeight = Number(item.baseWeight) > 0 ? Number(item.baseWeight) : 1000;
        item.minWeight = Number(item.minWeight) > 0 ? Number(item.minWeight) : 300;
        if (item.priceValue > 0) item.pricePerGram = item.priceValue / item.baseWeight;
    }
    return item;
}

let categoryIdsMigrated = false;
function normalizeMenuData(data) {
    if (data && syncCategoryIds(data)) categoryIdsMigrated = true; // kategoriya ID = kategoriya nomi
    if (data && data.items) {
        Object.values(data.items).forEach(list => (Array.isArray(list) ? list : []).forEach(normalizeMenuItem));
    }
    return data;
}

let menuData = { categories: {}, items: {} };
let ordersData = [];
let settingsData = { adminPasswordHash: null, passwordChangedAt: null };

// ---- Yangi standart mahsulotlarni (menu.json) KV'dagi menuga qo'shish ----
// Vercel'da jonli menu KV'da turadi, shuning uchun menu.json'ga qo'shilgan yangi taomlar o'z-o'zidan ko'rinmaydi.
// Yangi kategoriya/mahsulotga `since: N` belgisi qo'yiladi va menu.json'ning `seedVersion` i N ga ko'tariladi.
// Bir marta qo'shiladi (id bo'yicha takrorlanmaydi); admin o'chirgan ESKI taomlar qaytmaydi, chunki
// faqat `since` si KV'dagi appliedSeedVersion'dan katta bo'lganlar qo'shiladi.
function mergeSeedMenu(live, seed) {
    if (!live || !seed || !seed.items) return false;
    const seedVer = Number(seed.seedVersion) || 0;
    const liveVer = Number(live.appliedSeedVersion) || 0;
    if (seedVer <= liveVer) return false;
    live.categories = live.categories || {};
    live.items = live.items || {};
    for (const [cid, cat] of Object.entries(seed.categories || {})) {
        if ((Number(cat.since) || 0) > liveVer && !live.categories[cid]) {
            live.categories[cid] = cat;
            if (!Array.isArray(live.items[cid])) live.items[cid] = [];
        }
    }
    const have = new Set(Object.values(live.items).flat().map(i => i && i.id));
    for (const [cid, list] of Object.entries(seed.items)) {
        if (!live.categories[cid]) continue;
        if (!Array.isArray(live.items[cid])) live.items[cid] = [];
        for (const item of (Array.isArray(list) ? list : [])) {
            if (item && (Number(item.since) || 0) > liveVer && !have.has(item.id)) {
                const copy = JSON.parse(JSON.stringify(item));
                // `after: <id>` — shu mahsulotdan keyin joylashtiriladi (yo'q bo'lsa, oxiriga)
                const pos = copy.after ? live.items[cid].findIndex(i => i && i.id === copy.after) : -1;
                if (pos >= 0) live.items[cid].splice(pos + 1, 0, copy); else live.items[cid].push(copy);
                have.add(item.id);
            }
        }
    }
    // Mavjud mahsulotlarga bir martalik tuzatishlar (faqat ko'rsatilgan maydonlar yoziladi)
    for (const patch of (Array.isArray(seed.seedPatches) ? seed.seedPatches : [])) {
        if (!patch || !patch.id || !patch.fields || (Number(patch.since) || 0) <= liveVer) continue;
        for (const list of Object.values(live.items)) {
            const target = (Array.isArray(list) ? list : []).find(i => i && i.id === patch.id);
            if (target) Object.assign(target, JSON.parse(JSON.stringify(patch.fields)));
        }
    }
    live.appliedSeedVersion = seedVer;
    return true;
}

async function applySeedUpdates() {
    if (!storage.kvEnabled) return; // fayl rejimida menu.json o'zi jonli menu
    try {
        if (mergeSeedMenu(menuData, storage.loadBundledMenu())) {
            normalizeMenuData(menuData);
            await storage.saveMenuData(menuData);
            console.log(`✅ Menuga yangi standart mahsulotlar qo'shildi (seedVersion ${menuData.appliedSeedVersion})`);
        }
    } catch (e) {
        console.error('⚠️ Yangi mahsulotlarni qo\'shib bo\'lmadi (keyingi so\'rovda qayta uriniladi):', e.message);
    }
}

// KV javob bermasa, bir necha soniya uni qayta-qayta kutmaymiz (xotiradagi ma'lumot bilan ishlaymiz)
let kvDownUntil = 0;
const KV_COOLDOWN_MS = 15000;
const markKvDown = () => { kvDownUntil = Date.now() + KV_COOLDOWN_MS; };
const kvIsDown = () => Date.now() < kvDownUntil;

function withTimeout(promise, ms, label) {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms); })
    ]).finally(() => clearTimeout(timer));
}

// Ma'lumotlarni startda yuklash. Har bir API so'rovi shu va'daning tugashini kutadi,
// shuning uchun server endi ishga tushayotgan paytda kelgan so'rov bo'sh menu ko'rmaydi.
const initPromise = (async () => {
    const kvOn = storage.kvEnabled;
    // KV yoqilgan bo'lsa: faqat KV dan MUVAFFAQIYATLI o'qilgan ma'lumot asosiy hisoblanadi.
    // O'qib bo'lmasa, vaqtincha fayldagi nusxa ko'rsatiladi, lekin KV ga HECH NARSA yozilmaydi
    // (aks holda admin o'zgartirgan menu eski fayl ma'lumoti bilan almashib ketardi).
    const fromKv = (fn) => withTimeout(fn({ strict: true }), 6000, 'KV');
    try {
        menuData = normalizeMenuData(kvOn ? await fromKv(storage.loadMenuData) : await storage.loadMenuData());
        if (kvOn && categoryIdsMigrated) {
            // ID lar nomga moslanganda standart (seed) kategoriyalar qayta qo'shilib ketmasligi uchun versiyani hisobga olamiz
            const seedVer = Number((storage.loadBundledMenu() || {}).seedVersion) || 0;
            menuData.appliedSeedVersion = Math.max(Number(menuData.appliedSeedVersion) || 0, seedVer);
        }
        if (kvOn) await applySeedUpdates();
        if (kvOn && categoryIdsMigrated) {
            categoryIdsMigrated = false;
            await storage.saveMenuData(menuData);
            console.log('✅ Kategoriya ID lari nomiga moslandi va KV ga saqlandi');
        }
        console.log('✅ Menu data loaded');
    } catch (e) {
        console.error('❌ Menu load xatosi:', e.message);
        if (kvOn) {
            markKvDown();
            menuData = normalizeMenuData(storage.loadBundledMenu() || menuData);
            console.warn('⚠️ KV dan o\'qib bo\'lmadi: vaqtincha fayldagi menu ko\'rsatiladi, KV ga hech narsa yozilmaydi.');
        }
    }
    try {
        ordersData = (kvOn && !kvIsDown()) ? await fromKv(storage.loadOrdersData) : (kvOn ? storage.loadOrdersFile() : await storage.loadOrdersData());
        console.log('✅ Orders data loaded');
    } catch (e) {
        console.error('❌ Orders load xatosi:', e.message);
        if (kvOn) { markKvDown(); ordersData = storage.loadOrdersFile(); }
    }
    try {
        settingsData = (kvOn && !kvIsDown()) ? await fromKv(storage.loadSettings) : (kvOn ? storage.loadSettingsFile() : await storage.loadSettings());
    } catch (e) {
        console.error('❌ Settings load xatosi:', e.message);
        if (kvOn) { markKvDown(); settingsData = storage.loadSettingsFile(); }
    }
})();


// KV (doimiy saqlash) yoqilgan bo'lsa, Vercel'da bir nechta instance bo'lishi mumkin va admin o'zgartirgan
// ma'lumot hammasida bir xil bo'lishi kerak. Lekin har so'rovda uchala kalitni o'qish Upstash limitini tez
// tugatadi (bepul tarifda cheklangan), shuning uchun:
//   - har so'rov faqat o'ziga kerakli kalitni o'qiydi (need(...));
//   - o'qish natijasi qisqa muddat (TTL) xotirada turadi;
//   - yozuvchi so'rovlar (POST/PUT/DELETE) har doim yangisini o'qib, keyin o'zgartiradi;
//   - KV o'qilmasa, joriy xotiradagi ma'lumot saqlanadi (eski fayl ma'lumoti ustiga yozilmaydi).
const DATA_TTL_MS = { menu: 15000, orders: 5000, settings: 30000 };
const dataFreshAt = { menu: 0, orders: 0, settings: 0 };

async function refreshData(keys, force, seen, timeoutMs = 5000) {
    await initPromise;
    if (!storage.kvEnabled) return;
    for (const key of keys) {
        if (seen && seen.has(key)) continue;
        if (!force && Date.now() - dataFreshAt[key] < DATA_TTL_MS[key]) continue;
        if (kvIsDown()) continue; // KV yaqinda javob bermadi — xotiradagi nusxa ishlatiladi
        try {
            if (key === 'menu') {
                menuData = normalizeMenuData(await withTimeout(storage.loadMenuData({ strict: true }), timeoutMs, 'KV'));
                await applySeedUpdates();
            } else if (key === 'orders') {
                ordersData = await withTimeout(storage.loadOrdersData({ strict: true }), timeoutMs, 'KV');
            } else if (key === 'settings') {
                settingsData = await withTimeout(storage.loadSettings({ strict: true }), timeoutMs, 'KV');
            }
            dataFreshAt[key] = Date.now();
            if (seen) seen.add(key);
        } catch (err) {
            markKvDown();
            console.error(`❌ KV dan "${key}" o'qib bo'lmadi (xotiradagi nusxa ishlatiladi):`, err.message);
        }
    }
}

// timeoutMs: bitta KV o'qishi uchun ruxsat etilgan vaqt (buyurtma yo'lida qisqa — KV buyurtmani to'xtatmasligi kerak)
function needWithin(timeoutMs, ...keys) {
    return async (req, res, next) => {
        try {
            req._freshKeys = req._freshKeys || new Set();
            await refreshData(keys, req.method !== 'GET', req._freshKeys, timeoutMs);
        } catch (err) {
            console.error('❌ Ma\'lumotlarni yangilashda xato:', err.message);
        }
        next();
    };
}
const need = (...keys) => needWithin(5000, ...keys);

// O'zgartiruvchi (POST/PUT/DELETE) admin so'rovlari uchun: KV dan yangi ma'lumot o'qilmagan bo'lsa, so'rov rad etiladi,
// chunki eski xotira nusxasi asosida saqlash KV dagi haqiqiy (boshqa instance yozgan) ma'lumotni o'chirib yuborardi.
function needStrict(...keys) {
    const base = needWithin(5000, ...keys);
    return async (req, res, next) => {
        await base(req, res, async () => {
            if (storage.kvEnabled && req.method !== 'GET' && !keys.every(k => req._freshKeys && req._freshKeys.has(k))) {
                return res.status(503).json({
                    success: false,
                    error: "Saqlash bazasi (KV) bilan aloqa yo'q — o'zgarish saqlanmadi (eski ma'lumot ustiga yozib yubormaslik uchun). Biroz kutib qayta urinib ko'ring.",
                    code: 'KV_UNREACHABLE'
                });
            }
            next();
        });
    };
}

// ============================================
// JOYLASHUV SOZLAMALARI (admin paneldan boshqariladi)
// ============================================
const DEFAULT_LOCATIONS = {
    stol:   { enabled: true, label: 'Stol', max: 18 },
    kabina: { enabled: true, label: 'Kabina', max: 3 },
    tabcha: { enabled: true, label: 'Tabchan (karavot)', max: 3 },
    divan:  { enabled: true, label: 'Divan', max: 4 },
    self:   { enabled: true, label: "O'zi xizmat (olib ketish)", noFee: true }
};
function normalizeLocations(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    for (const key of Object.keys(DEFAULT_LOCATIONS)) {
        const d = DEFAULT_LOCATIONS[key];
        const r = src[key] && typeof src[key] === 'object' ? src[key] : {};
        const label = typeof r.label === 'string' && r.label.trim() ? r.label.trim().slice(0, 40) : d.label;
        const item = { enabled: r.enabled === undefined ? d.enabled : r.enabled === true, label };
        if (key === 'self') {
            item.noFee = r.noFee === undefined ? d.noFee : r.noFee === true;
        } else {
            const m = parseInt(r.max, 10);
            item.max = Number.isInteger(m) ? Math.min(99, Math.max(1, m)) : d.max;
        }
        out[key] = item;
    }
    return out;
}
function getLocations() { return normalizeLocations(settingsData && settingsData.locations); }

app.use('/api/', async (req, res, next) => { req._t0 = Date.now(); await initPromise; next(); });
app.use('/api/menu', need('menu'));
app.use('/api/order', needWithin(2000, 'menu', 'orders', 'settings'));
app.use('/api/locations', need('settings'));
app.use('/api/admin/menu', needStrict('menu'));
app.use('/api/admin/categories', needStrict('menu'));
app.use('/api/admin/orders', needStrict('orders'));
app.use('/api/admin/password', needStrict('settings'));
app.use('/api/admin/locations', needStrict('settings'));
app.use('/api/admin', need('settings'));

// ============================================
// KONFIGURATSIYA
// ============================================

// XAVFSIZLIK: parol kodda yozilmaydi. Faqat .env / Vercel environment dan olinadi.
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
initPromise.then(() => {
    if (!adminAuthConfigured()) {
        console.warn('⚠️ Admin paroli sozlanmagan — .env ga ADMIN_PASSWORD=... qo\'shing (yoki data/settings.json).');
    }
});

const ENV_SESSION_SECRET = process.env.SESSION_SECRET || '';
const RANDOM_SECRET = crypto.randomBytes(32).toString('hex');

function safeEqual(a, b) {
    const ha = crypto.createHash('sha256').update(String(a)).digest();
    const hb = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(ha, hb);
}

function hashPassword(password) {
    const salt = crypto.randomBytes(16);
    const hash = crypto.scryptSync(password, salt, 64);
    return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPasswordHash(password, stored) {
    try {
        const [alg, saltHex, hashHex] = String(stored).split('$');
        if (alg !== 'scrypt') return false;
        const hash = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
        return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
    } catch (e) {
        return false;
    }
}

function adminAuthConfigured() {
    return !!(settingsData.adminPasswordHash || ADMIN_PASSWORD);
}

function verifyAdminPassword(password) {
    if (!password || typeof password !== 'string') return false;
    if (settingsData.adminPasswordHash) return verifyPasswordHash(password, settingsData.adminPasswordHash);
    if (ADMIN_PASSWORD) return safeEqual(password, ADMIN_PASSWORD);
    return false;
}

// Sessiya kaliti parol xeshiga bog'liq: parol o'zgarsa, eski tokenlarning hammasi bekor bo'ladi.
function sessionKey() {
    const base = ENV_SESSION_SECRET || RANDOM_SECRET;
    return crypto.createHash('sha256')
        .update('session:' + base + ':' + (settingsData.adminPasswordHash || ADMIN_PASSWORD || ''))
        .digest('hex');
}

function createSessionToken() {
    const payload = { exp: Date.now() + 24 * 60 * 60 * 1000 }; // 24 soat
    const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', sessionKey()).update(data).digest('base64url');
    return `${data}.${sig}`;
}

function verifySessionToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return false;
    const [data, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', sessionKey()).update(data).digest('base64url');
    if (!sig || !safeEqual(sig, expected)) return false;
    try {
        const payload = JSON.parse(Buffer.from(data, 'base64url').toString());
        return Date.now() <= payload.exp;
    } catch {
        return false;
    }
}

// ============================================
// ADMIN AUTHENTICATION MIDDLEWARE
// ============================================

function requireAdmin(req, res, next) {
    const sessionId = req.headers.authorization?.replace('Bearer ', '') || req.query.session;

    if (!verifySessionToken(sessionId)) {
        return res.status(401).json({ error: 'Ruxsat berilmagan. Iltimos, tizimga kiring.' });
    }

    next();
}

// Async route lar uchun xato ushlash wrapper'i. Aks holda async funksiyadagi
// reject Express tomonidan ushlanmaydi va so'rov "osilib" qoladi.
function asyncHandler(fn) {
    return (req, res, next) => {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
}

// ============================================
// API ROUTES
// ============================================

// ============================================
// BUYURTMA YORDAMCHI FUNKSIYALARI
// ============================================

const MAX_ORDER_ITEMS = 50;
const MAX_QTY = 99;

// Menudan mahsulotni ID bo'yicha topish
function findMenuItemById(id) {
    if (!id || !menuData || !menuData.items) return null;
    for (const category in menuData.items) {
        const found = (menuData.items[category] || []).find(i => i.id === id);
        if (found) return found;
    }
    return null;
}

// Xizmat haqi (8%): mijoz saytda ko'radigan hisob bilan BIR XIL yaxlitlash
// (500 dan katta qoldiq yuqoriga, kichik pastga — 1000 so'mgacha).
function calcServiceFee(total) {
    const raw = total * 0.08;
    const remainder = raw % 1000;
    return remainder >= 500 ? Math.ceil(raw / 1000) * 1000 : Math.floor(raw / 1000) * 1000;
}

/**
 * Buyurtma qatorini tekshirish va narxni SERVER tomonida hisoblash.
 * - itemId bo'lsa: narx menudan olinadi (mijoz narxni o'zgartira olmaydi,
 *   admin narxni o'zgartirsa eski savat ham to'g'ri hisoblanadi).
 * - itemId bo'lmasa (eski mijoz / offline navbat): mijoz yuborgan narx ishlatiladi.
 * Qaytaradi: { ok:true, line } yoki { ok:false, error }
 */
function buildOrderLine(raw) {
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'Noto\'g\'ri mahsulot ma\'lumoti' };

    const quantity = parseInt(raw.quantity, 10);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) {
        return { ok: false, error: `Miqdor 1 dan ${MAX_QTY} gacha bo'lishi kerak` };
    }

    const menuItem = findMenuItemById(raw.itemId);
    let product = String(raw.product || '').trim().slice(0, 120);
    // Admin menudan o'chirgan mahsulot (eski savatda qolgan bo'lishi mumkin) qabul qilinmaydi
    if (raw.itemId && !menuItem) {
        return { ok: false, error: `"${product || 'Mahsulot'}" menudan olib tashlangan. Savatni yangilang.` };
    }
    let unitPrice = 0;
    let variant = '';
    let verified = false;

    if (menuItem) {
        if (menuItem.available === false) {
            return { ok: false, error: `"${menuItem.title}" hozircha mavjud emas` };
        }
        verified = true;
        product = menuItem.title;

        if (menuItem.hasSizes && menuItem.sizes && Object.keys(menuItem.sizes).length > 0) {
            const sizeKey = raw.size && menuItem.sizes[raw.size] ? raw.size : Object.keys(menuItem.sizes)[0];
            const sizeData = menuItem.sizes[sizeKey];
            unitPrice = parsePrice(sizeData.price);
            variant = sizeData.desc || sizeKey;
        } else if (menuItem.hasWeight && menuItem.pricePerGram) {
            const minW = parseInt(menuItem.minWeight, 10) || 100;
            const weight = parseInt(raw.weight, 10) || parseInt(menuItem.baseWeight, 10) || 1000;
            if (weight < minW || weight > 20000) {
                return { ok: false, error: `"${menuItem.title}" uchun og'irlik ${minW} g dan kam bo'lmasligi kerak` };
            }
            unitPrice = Math.round(weight * Number(menuItem.pricePerGram));
            variant = `${weight} g`;
        } else {
            unitPrice = parsePrice(menuItem.price) || parsePrice(menuItem.priceValue);
        }
    } else {
        if (!product) return { ok: false, error: 'Mahsulot nomi kiritilmagan' };
        unitPrice = parsePrice(raw.price);
        variant = String(raw.variant || '').trim().slice(0, 40);
    }

    if (!unitPrice || unitPrice < 0) {
        return { ok: false, error: `"${product}" narxi aniqlanmadi` };
    }

    const name = variant && !product.includes(`(${variant})`) ? `${product} (${variant})` : product;
    return {
        ok: true,
        line: {
            itemId: menuItem ? menuItem.id : null,
            product: name,
            quantity,
            unitPrice,
            price: formatPrice(unitPrice), // admin panel / eski format bilan moslik
            lineTotal: unitPrice * quantity,
            verified
        }
    };
}

// ============================================
// BUYURTMA YUBORISH API
// ============================================
app.post('/api/order', async (req, res) => {
    // Spamdan himoya: bitta IP dan daqiqasiga 10 ta buyurtma
    if (!rateLimit('order:' + (req.ip || 'unknown'), 10, 60 * 1000)) {
        return res.status(429).json({ success: false, error: 'Juda ko\'p so\'rov. Bir daqiqadan so\'ng urinib ko\'ring.' });
    }

    try {
        const body = req.body || {};
        const { items, tableNumber, kabinaNumber, tabchaNumber, divanNumber, address } = body;

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, error: 'Mahsulotlar kiritilmagan' });
        }
        if (items.length > MAX_ORDER_ITEMS) {
            return res.status(400).json({ success: false, error: 'Bitta buyurtmada juda ko\'p mahsulot' });
        }

        // Har bir qatorni tekshirish + narxni hisoblash
        const lines = [];
        for (const raw of items) {
            const result = buildOrderLine(raw);
            if (!result.ok) {
                return res.status(400).json({ success: false, error: result.error });
            }
            lines.push(result.line);
        }

        // Joylashuvni admin sozlamalari bo'yicha tekshirish
        const LOC = getLocations();
        const selfService = body.selfService === true;
        // Olib ketadigan mijozning telefon raqami: buyurtmani topshirishda mijoz shu raqamni aytadi
        const phone = selfService ? phoneUtil.normalizePhone(body.phone) : null;
        const locError = (() => {
            if (selfService) {
                if (!LOC.self.enabled) return "O'zi xizmat hozir mavjud emas";
                if (!phone) return "Olib ketish uchun telefon raqamingizni kiriting (+998 XX XXX XX XX)";
                return null;
            }
            for (const [key, val] of [['stol', tableNumber], ['kabina', kabinaNumber], ['tabcha', tabchaNumber], ['divan', divanNumber]]) {
                if (val === undefined || val === null || val === '') continue;
                const cfg = LOC[key];
                if (!cfg.enabled) return `${cfg.label} hozir mavjud emas`;
                const n = String(val).trim();
                if (!/^\d{1,2}$/.test(n) || Number(n) < 1 || Number(n) > cfg.max) return `${cfg.label} raqami 1 dan ${cfg.max} gacha bo'lishi kerak`;
            }
            return null;
        })();
        if (locError) return res.status(400).json({ success: false, error: locError });

        const clean = (v, n = 80) => (v === undefined || v === null || v === '') ? null : String(v).trim().slice(0, n);
        const totalAmount = lines.reduce((sum, l) => sum + l.lineTotal, 0);
        // O'zi xizmat qilsa (admin sozlamasiga qarab) xizmat haqi qo'shilmaydi
        const serviceFee = (selfService && LOC.self.noFee) ? 0 : calcServiceFee(totalAmount);
        const finalTotal = totalAmount + serviceFee;

        // Takroriy yuborishdan himoya (mijoz qayta bosganda / tarmoq uzilib qayta urinsa)
        const clientOrderId = /^[A-Za-z0-9_-]{8,64}$/.test(String(body.clientOrderId || '')) ? String(body.clientOrderId) : null;
        let order = clientOrderId ? ordersData.find(o => o.clientOrderId === clientOrderId) : null;

        if (order) {
            console.log('↩️ Takroriy buyurtma (allaqachon qabul qilingan):', order.id);
            return res.json({ success: true, duplicate: true, message: 'Buyurtma yuborilgan', orderId: order.id });
        }

        const now = new Date().toISOString();
        if (!order) {
            const orderId = `order_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
            order = {
                id: orderId,
                shortId: orderId.slice(-4).toUpperCase(),
                clientOrderId,
                items: lines,
                tableNumber: clean(tableNumber),
                kabinaNumber: clean(kabinaNumber),
                tabchaNumber: clean(tabchaNumber),
                divanNumber: clean(divanNumber),
                address: clean(address, 200),
                selfService,
                phone,
                comment: clean(body.comment, 200),
                totalAmount,
                serviceFee,
                finalTotal,
                status: 'pending',
                timestamp: now,
                createdAt: now
            };
            ordersData.push(order);
        }

        // Buyurtma faqat admin panelga tushadi: saqlash muvaffaqiyatli bo'lsagina mijozga "qabul qilindi" deymiz
        order.updatedAt = new Date().toISOString();
        try {
            await withTimeout(storage.saveOrdersData(ordersData), 8000, 'KV saqlash');
        } catch (saveErr) {
            if (storage.kvEnabled) markKvDown();
            ordersData = ordersData.filter(o => o !== order);
            console.error(`❌ Buyurtma #${order.shortId} saqlanmadi:`, saveErr.message);
            return res.status(503).json({
                success: false,
                error: 'Buyurtma qabul qilinmadi. Iltimos, qayta urinib ko\'ring yoki ofitsiantga ayting.',
                retryable: true,
                code: 'SAVE_FAILED'
            });
        }

        console.log(`✅ Buyurtma #${order.shortId} qabul qilindi (${order.items.length} ta mahsulot, ${order.finalTotal} so'm)`);
        return res.json({ success: true, message: 'Buyurtma yuborildi!', orderId: order.id, shortId: order.shortId });
    } catch (error) {
        console.error('❌ /api/order xatosi:', error);
        return res.status(500).json({ success: false, error: 'Server xatosi. Qayta urinib ko\'ring.', code: 'SRV' });
    }
});

// Health check endpoint (for debugging Vercel deployment)
app.get('/api/health', (req, res) => {
    console.log('🔍 Health check requested from:', req.ip || req.connection.remoteAddress);
    const health = {
        status: 'ok',
        timestamp: new Date().toISOString(),
        environment: process.env.NODE_ENV || 'development',
        nodeEnv: process.env.NODE_ENV,
        menuItemsCount: Object.values(menuData.items || {}).flat().length
    };
    res.json(health);
});

// Debug endpoint — faqat admin uchun (ilgari hamma ochiq edi va server ma'lumotlarini ko'rsatardi)
app.get('/api/debug', requireAdmin, (req, res) => {
    res.json({
        env: {
            NODE_ENV: process.env.NODE_ENV || 'not set',
            KV_ENABLED: !!storage.kvEnabled
        },
        server: { uptime: process.uptime(), platform: process.platform }
    });
});

// Saqlash bazasi (KV/Redis) holatini tekshirish (admin): yozib-o'qib ko'radi va sababini tushuntiradi
// Joylashuv sozlamalari: mijoz saytiga ochiq (faqat shu bo'lim, parol xeshi chiqmaydi)
app.get('/api/locations', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getLocations());
});
app.get('/api/admin/locations', requireAdmin, (req, res) => res.json(getLocations()));
app.put('/api/admin/locations', requireAdmin, asyncHandler(async (req, res) => {
    const locations = normalizeLocations(req.body);
    if (!Object.values(locations).some(l => l.enabled)) {
        return res.status(400).json({ error: "Kamida bitta joylashuv turi yoqilgan bo'lishi kerak" });
    }
    const next = { ...settingsData, locations };
    let persisted = false;
    try { persisted = await storage.saveSettings(next); } catch (e) { console.error('Joylashuvni saqlash xatosi:', e.message); }
    if (!persisted) {
        return res.status(500).json({ error: "Saqlab bo'lmadi (Vercel'da doimiy saqlash uchun KV/Redis ulang)." });
    }
    settingsData = next;
    res.json({ success: true, locations });
}));

app.get('/api/admin/kv-status', requireAdmin, asyncHandler(async (req, res) => {
    const ping = await storage.kvPing();
    res.json({
        ...ping,
        onVercel: !!process.env.VERCEL,
        ordersCount: ordersData.length,
        ordersKB: Math.round(JSON.stringify(ordersData).length / 1024),
        menuKB: Math.round(JSON.stringify(menuData).length / 1024)
    });
}));

// ============================================
// ESKI BAZADAN TIKLASH
// Ilgari ikkala sayt bitta "menu" kalitiga yozgan. Shu yerdan Caffendi mahsulotlarini qaytarib olish mumkin.
// Tiklash hech narsani o'chirmaydi: faqat hozirgi menyuda yo'q bo'limlar va mahsulotlar qo'shiladi.
// ============================================
function summarizeMenu(m) {
    const cats = Object.entries((m && m.categories) || {}).map(([id, c]) => ({
        id, name: c && c.name, count: Array.isArray(m.items && m.items[id]) ? m.items[id].length : 0
    }));
    return { categories: cats, total: cats.reduce((s, c) => s + c.count, 0) };
}

// src dagi bo'limlar va mahsulotlardan target da yo'qlarini qo'shadi (mavjudini o'zgartirmaydi/o'chirmaydi)
function mergeMenuInto(target, src) {
    let addedCats = 0, addedItems = 0;
    for (const [cid, cat] of Object.entries(src.categories || {})) {
        if (!target.categories[cid]) { target.categories[cid] = cat; addedCats++; }
        if (!Array.isArray(target.items[cid])) target.items[cid] = [];
        const have = new Set(target.items[cid].map(i => i.id));
        for (const it of (src.items && src.items[cid]) || []) {
            if (!have.has(it.id)) { target.items[cid].push(it); have.add(it.id); addedItems++; }
        }
    }
    return { addedCats, addedItems };
}

app.get('/api/admin/legacy-menu', requireAdmin, asyncHandler(async (req, res) => {
    const legacy = await storage.peekLegacyMenu();
    if (!legacy) return res.json({ found: false });
    const copy = JSON.parse(JSON.stringify(legacy));
    syncCategoryIds(copy);
    res.json({ found: true, ...summarizeMenu(copy), current: summarizeMenu(menuData) });
}));

app.post('/api/admin/legacy-menu/restore', requireAdmin, asyncHandler(async (req, res) => {
    const legacy = await storage.peekLegacyMenu();
    if (!legacy) return res.status(404).json({ error: "Eski bazada menyu topilmadi" });
    const src = JSON.parse(JSON.stringify(legacy));
    syncCategoryIds(src);
    const { addedCats, addedItems } = mergeMenuInto(menuData, src);
    await storage.saveMenuData(menuData);
    res.json({ success: true, addedCats, addedItems });
}));

// Loyiha ichidagi tayyor menyu (data/menu.json) dan yo'q mahsulotlarni qo'shish.
// Masalan: menyu faylda yangilangan, lekin bazada eski menyu turibdi.
app.post('/api/admin/bundled-menu/merge', requireAdmin, asyncHandler(async (req, res) => {
    const bundled = storage.loadBundledMenu();
    if (!bundled || !bundled.categories) return res.status(404).json({ error: "Loyihada tayyor menyu (data/menu.json) topilmadi" });
    const src = JSON.parse(JSON.stringify(bundled));
    syncCategoryIds(src);
    const { addedCats, addedItems } = mergeMenuInto(menuData, src);
    if (addedCats || addedItems) await storage.saveMenuData(menuData);
    res.json({ success: true, addedCats, addedItems });
}));

// ============================================
// MENU API (Public)
// ============================================

// Get full menu
app.get('/api/menu', (req, res) => {
    res.setHeader('Cache-Control', 'no-store'); // admin o'zgartirsa, mijoz darhol yangisini ko'rsin
    res.json(menuData);
});

// Get menu by category
app.get('/api/menu/:category', (req, res) => {
    const category = req.params.category;
    if (menuData.items && menuData.items[category]) {
        res.json(menuData.items[category]);
    } else {
        res.status(404).json({ error: 'Kategoriya topilmadi' });
    }
});

// ============================================
// ADMIN AUTHENTICATION API
// ============================================

// Admin login
app.post('/api/admin/login', (req, res) => {
    if (!adminAuthConfigured()) {
        return res.status(503).json({ error: 'Admin paroli sozlanmagan (.env dagi ADMIN_PASSWORD yoki data/settings.json).' });
    }
    // Parolni tanlab topishdan himoya: 10 daqiqada 8 ta urinish
    if (!rateLimit('login:' + (req.ip || 'unknown'), 8, 10 * 60 * 1000)) {
        return res.status(429).json({ error: 'Juda ko\'p urinish. Birozdan so\'ng qayta urinib ko\'ring.' });
    }
    const password = (req.body && typeof req.body.password === 'string') ? req.body.password : '';

    if (verifyAdminPassword(password)) {
        const sessionId = createSessionToken();
        const expires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

        console.log('✅ Admin login successful');
        res.json({
            success: true,
            session: sessionId,
            expires: expires.toISOString()
        });
    } else {
        console.log('❌ Admin login failed - wrong password');
        res.status(401).json({ error: 'Noto\'g\'ri parol' });
    }
});

// ---- Parolni boshqarish ----
// Parol xesh ko'rinishida saqlanadi, shuning uchun uni "ko'rib" bo'lmaydi (bu xavfsizlik uchun).
app.get('/api/admin/password-info', requireAdmin, (req, res) => {
    res.json({
        source: settingsData.adminPasswordHash ? 'custom' : 'env',
        changedAt: settingsData.passwordChangedAt || null,
        envFallbackAvailable: !!ADMIN_PASSWORD,
        persistent: !!(storage.kvEnabled || !process.env.VERCEL)
    });
});

app.post('/api/admin/password', requireAdmin, asyncHandler(async (req, res) => {
    if (!rateLimit('pw:' + (req.ip || 'unknown'), 8, 10 * 60 * 1000)) {
        return res.status(429).json({ error: 'Juda ko\'p urinish. Birozdan so\'ng qayta urinib ko\'ring.' });
    }
    const { currentPassword, newPassword } = req.body || {};
    if (!verifyAdminPassword(currentPassword)) {
        return res.status(401).json({ error: 'Joriy parol noto\'g\'ri' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 100) {
        return res.status(400).json({ error: 'Yangi parol kamida 6 ta belgidan iborat bo\'lishi kerak' });
    }
    const next = { ...settingsData, adminPasswordHash: hashPassword(newPassword), passwordChangedAt: new Date().toISOString() };
    let persisted = false;
    try { persisted = await storage.saveSettings(next); } catch (e) { console.error('Parolni saqlash xatosi:', e.message); }
    if (!persisted) {
        return res.status(500).json({ error: 'Parolni saqlab bo\'lmadi (Vercel\'da doimiy saqlash uchun KV/Redis ulang).' });
    }
    settingsData = next;
    console.log('🔑 Admin paroli o\'zgartirildi');
    // Eski sessiyalar bekor bo'ldi — joriy foydalanuvchiga yangi token beramiz
    res.json({ success: true, session: createSessionToken(), expires: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() });
}));

// Panelda o'rnatilgan parolni o'chirib, .env dagi ADMIN_PASSWORD ga qaytish.
// (Parolsiz kirishga ruxsat berilmaydi — admin panel hamma uchun ochiq bo'lib qolmasligi uchun.)
app.post('/api/admin/password/reset', requireAdmin, asyncHandler(async (req, res) => {
    if (!rateLimit('pw:' + (req.ip || 'unknown'), 8, 10 * 60 * 1000)) {
        return res.status(429).json({ error: 'Juda ko\'p urinish. Birozdan so\'ng qayta urinib ko\'ring.' });
    }
    if (!verifyAdminPassword((req.body || {}).currentPassword)) {
        return res.status(401).json({ error: 'Joriy parol noto\'g\'ri' });
    }
    if (!settingsData.adminPasswordHash) {
        return res.status(400).json({ error: 'Panelda o\'rnatilgan parol yo\'q (hozir .env dagi parol ishlatilmoqda)' });
    }
    if (!ADMIN_PASSWORD) {
        return res.status(400).json({ error: '.env da ADMIN_PASSWORD yo\'q — parolni o\'chirsangiz, panelga kira olmay qolasiz. Avval .env ga ADMIN_PASSWORD qo\'shing.' });
    }
    const next = { ...settingsData, adminPasswordHash: null, passwordChangedAt: new Date().toISOString() };
    let persisted = false;
    try { persisted = await storage.saveSettings(next); } catch (e) { console.error(e.message); }
    if (!persisted) return res.status(500).json({ error: 'Saqlab bo\'lmadi' });
    settingsData = next;
    res.json({ success: true, session: createSessionToken(), expires: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() });
}));

// Admin logout
app.post('/api/admin/logout', requireAdmin, (req, res) => {
    // Stateless token: klient tomonida o'chiriladi, serverda saqlash shart emas
    res.json({ success: true });
});

// Check admin session
app.get('/api/admin/check', requireAdmin, (req, res) => {
    // KV faqat production (Vercel) muhitida majburiy. Lokal ishlab chiqishda
    // fayl saqlash yetarli, shuning uchun ogohlantirish ko'rsatilmaydi.
    const kvRequired = !!(process.env.VERCEL || process.env.NODE_ENV === 'production');
    res.json({
        valid: true,
        expires: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        kvEnabled: storage.kvEnabled,
        kvRequired
    });
});

// ============================================
// ADMIN MENU CRUD API
// ============================================

// Get all menu items (admin)
app.get('/api/admin/menu', requireAdmin, (req, res) => {
    res.json(menuData);
});

// Get single item by ID
app.get('/api/admin/menu/item/:id', requireAdmin, (req, res) => {
    const itemId = req.params.id;
    let foundItem = null;
    let foundCategory = null;
    
    for (const category in menuData.items) {
        const item = menuData.items[category].find(i => i.id === itemId);
        if (item) {
            foundItem = item;
            foundCategory = category;
            break;
        }
    }
    
    if (foundItem) {
        res.json({ ...foundItem, category: foundCategory });
    } else {
        res.status(404).json({ error: 'Mahsulot topilmadi' });
    }
});

// Create new menu item
app.post('/api/admin/menu', requireAdmin, asyncHandler(async (req, res) => {
    const { category, title, description, price, priceValue, image, hasSizes, sizes, hasWeight, baseWeight, pricePerGram, minWeight, available } = req.body;
    
    if (!category || !title || !price) {
        return res.status(400).json({ error: 'Kategoriya, nom va narx majburiy' });
    }
    if (parsePrice(price) <= 0) {
        return res.status(400).json({ error: 'Narx noto\'g\'ri' });
    }
    
    if (!menuData.items[category]) {
        return res.status(400).json({ error: 'Noto\'g\'ri kategoriya' });
    }
    
    const newItem = {
        id: `${category}_${Date.now()}`,
        title,
        description: description || '',
        price,
        priceValue: priceValue || parsePrice(price),
        image: image || '',
        hasSizes: hasSizes || false,
        sizes: sizes || {},
        hasWeight: hasWeight || false,
        baseWeight: baseWeight || 1000,
        pricePerGram: pricePerGram || 0,
        minWeight: minWeight || 300,
        available: available !== false
    };
    
    normalizeMenuItem(newItem);
    if (!Array.isArray(menuData.items[category])) menuData.items[category] = [];
    menuData.items[category].push(newItem);
    await storage.saveMenuData(menuData);
    
    console.log(`✅ New item created: ${title} in ${category}`);
    res.json({ success: true, item: newItem });
}));

// Update menu item
app.put('/api/admin/menu/:id', requireAdmin, asyncHandler(async (req, res) => {
    const itemId = req.params.id;
    const updates = req.body;
    
    let foundItem = null;
    let foundCategory = null;
    
    for (const category in menuData.items) {
        const index = menuData.items[category].findIndex(i => i.id === itemId);
        if (index !== -1) {
            foundItem = menuData.items[category][index];
            foundCategory = category;
            break;
        }
    }
    
    if (!foundItem) {
        return res.status(404).json({ error: 'Mahsulot topilmadi' });
    }
    
    if (updates.price !== undefined && parseMenuPrice(updates.price) <= 0) {
        return res.status(400).json({ error: 'Narx noto\'g\'ri' });
    }

    // Update fields
    const allowedFields = ['title', 'description', 'price', 'priceValue', 'image', 'hasSizes', 'sizes', 'hasWeight', 'baseWeight', 'pricePerGram', 'minWeight', 'available'];
    allowedFields.forEach(field => {
        if (updates[field] !== undefined) {
            foundItem[field] = updates[field];
        }
    });
    // Mahsulotni boshqa kategoriyaga ko'chirish
    if (updates.category && updates.category !== foundCategory && menuData.items[updates.category]) {
        const idx = menuData.items[foundCategory].findIndex(i => i.id === itemId);
        menuData.items[foundCategory].splice(idx, 1);
        menuData.items[updates.category].push(foundItem);
    }
    // priceValue, og'irlik narxi va hajm/og'irlik belgilari narx matniga moslanadi
    normalizeMenuItem(foundItem);
    
    await storage.saveMenuData(menuData);
    
    console.log(`✅ Item updated: ${foundItem.title}`);
    res.json({ success: true, item: foundItem });
}));

// Delete menu item
app.delete('/api/admin/menu/:id', requireAdmin, asyncHandler(async (req, res) => {
    const itemId = req.params.id;
    
    for (const category in menuData.items) {
        const index = menuData.items[category].findIndex(i => i.id === itemId);
        if (index !== -1) {
            const deleted = menuData.items[category].splice(index, 1)[0];
            await storage.saveMenuData(menuData);
            console.log(`✅ Item deleted: ${deleted.title}`);
            return res.json({ success: true, deleted: deleted.title });
        }
    }
    
    res.status(404).json({ error: 'Mahsulot topilmadi' });
}));

// ============================================
// ADMIN CATEGORIES API
// ============================================

// Get all categories
app.get('/api/admin/categories', requireAdmin, (req, res) => {
    res.json(menuData.categories || {});
});

// Create new category
app.post('/api/admin/categories', requireAdmin, asyncHandler(async (req, res) => {
    const { name, icon } = req.body;
    
    if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Kategoriya nomi majburiy' });
    }
    // ID nomdan avtomatik hosil qilinadi (lotin harflari, raqam, _). Nomda lotin harf bo'lmasa (masalan faqat emoji) — tartib raqami
    const id = slugifyCategoryName(name) || `kategoriya_${Date.now()}`;
    
    if (menuData.categories[id]) {
        return res.status(400).json({ error: 'Bu kategoriya allaqachon mavjud' });
    }
    
    menuData.categories[id] = { name, icon: icon || '🍽️' };
    menuData.items[id] = [];
    await storage.saveMenuData(menuData);
    
    console.log(`✅ Category created: ${name}`);
    res.json({ success: true, category: { id, ...menuData.categories[id] } });
}));

// Update category
app.put('/api/admin/categories/:id', requireAdmin, asyncHandler(async (req, res) => {
    const categoryId = req.params.id;
    const { name, icon } = req.body;
    
    if (!menuData.categories[categoryId]) {
        return res.status(404).json({ error: 'Kategoriya topilmadi' });
    }
    
    const cat = menuData.categories[categoryId];
    if (name) cat.name = name;
    if (icon) cat.icon = icon;
    if (name) syncCategoryIds(menuData); // nom o'zgarsa ID ham nomga moslanadi
    const newId = Object.keys(menuData.categories).find(k => menuData.categories[k] === cat) || categoryId;
    
    await storage.saveMenuData(menuData);
    res.json({ success: true, category: { id: newId, ...cat } });
}));

// Delete category
app.delete('/api/admin/categories/:id', requireAdmin, asyncHandler(async (req, res) => {
    const categoryId = req.params.id;
    
    if (!menuData.categories[categoryId]) {
        return res.status(404).json({ error: 'Kategoriya topilmadi' });
    }
    
    delete menuData.categories[categoryId];
    delete menuData.items[categoryId];
    await storage.saveMenuData(menuData);
    
    console.log(`✅ Category deleted: ${categoryId}`);
    res.json({ success: true });
}));

// ============================================
// ADMIN ORDERS API
// ============================================

// Get all orders
app.get('/api/admin/orders', requireAdmin, (req, res) => {
    res.json(ordersData);
});

// Get single order
app.get('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const order = ordersData.find(o => o.id === req.params.id);
    if (order) {
        res.json(order);
    } else {
        res.status(404).json({ error: 'Buyurtma topilmadi' });
    }
});

// Update order status
app.put('/api/admin/orders/:id', requireAdmin, asyncHandler(async (req, res) => {
    const { status } = req.body;
    const orderIndex = ordersData.findIndex(o => o.id === req.params.id);
    
    if (orderIndex === -1) {
        return res.status(404).json({ error: 'Buyurtma topilmadi' });
    }
    if (status && !['pending', 'processing', 'completed', 'cancelled'].includes(status)) {
        return res.status(400).json({ error: 'Noto\'g\'ri holat' });
    }
    
    const order = ordersData[orderIndex];
    const before = { status: order.status, updatedAt: order.updatedAt };
    order.status = status || order.status;
    order.updatedAt = new Date().toISOString();
    try {
        await storage.saveOrdersData(ordersData);
    } catch (e) {
        Object.assign(order, before); // saqlanmadi — holat qaytariladi
        throw e;
    }
    
    res.json({ success: true, order: ordersData[orderIndex] });
}));

// Delete order
app.delete('/api/admin/orders/:id', requireAdmin, asyncHandler(async (req, res) => {
    const orderIndex = ordersData.findIndex(o => o.id === req.params.id);

    if (orderIndex === -1) {
        return res.status(404).json({ error: 'Buyurtma topilmadi' });
    }

    // Avval nusxa ustida o'zgartirib saqlaymiz: KV yozilmasa, xotiradagi ro'yxat buzilmaydi
    const deleted = ordersData[orderIndex];
    const remaining = ordersData.filter((o, i) => i !== orderIndex);
    await storage.saveOrdersData(remaining);
    ordersData = remaining;

    console.log(`🗑️ Buyurtma o'chirildi: ${deleted.id}`);
    res.json({ success: true, order: deleted });
}));

// ============================================
// STATIK FAYLLAR
// ============================================

// Statik fayllarni serv qilish (API dan KEYIN)
const publicPath = path.join(__dirname, 'public');

// Admin panel, service worker va manifest fayllari uchun keshni o'chirish.
// Aks holda brauzer eski admin.js ni keshdan oladi va o'zgarishlar
// (masalan, o'chirish tugmasi logikasi) ishlamay qoladi.
function setNoCacheHeaders(res, filePath) {
    if (/[\\/](admin|sw|manifest)(\.|$)/.test(filePath)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
}

const staticOptions = {
    maxAge: 86400000,
    etag: true,
    lastModified: true,
    setHeaders: setNoCacheHeaders
};

// XAVFSIZLIK: faqat public/ papkasi beriladi. Ilgari butun loyiha papkasi
// (express.static(__dirname)) ochiq edi — server.js, data/orders.json (mijoz buyurtmalari),
// loglar va boshqa ichki fayllarni hamma yuklab olishi mumkin edi.
if (fs.existsSync(publicPath)) {
    app.use(express.static(publicPath, staticOptions));
}

// Explicit routes for PWA files (service worker and manifest)
app.get('/sw.js', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Content-Type', 'application/javascript');
    res.sendFile(path.join(publicPath, 'sw.js'));
});
app.get('/manifest.json', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Content-Type', 'application/manifest+json');
    res.sendFile(path.join(publicPath, 'manifest.json'));
});

// Favicon - brauzer har doim /favicon.ico so'raydi. Fayl bo'lmasa ham
// 404 xato chiqarmasligi uchun bo'sh javob (204) qaytaramiz.
app.get('/favicon.ico', (req, res) => {
    res.status(204).end();
});

// Admin panel routes
app.get('/admin', (req, res) => {
    res.sendFile(path.join(publicPath, 'admin.html'));
});

app.get('/admin.html', (req, res) => {
    res.sendFile(path.join(publicPath, 'admin.html'));
});

// index.html uchun alohida yo'l
app.get('/', (req, res) => {
    res.sendFile(path.join(publicPath, 'index.html'));
});

// ============================================
// YORDAMCHI FUNKTSIYALAR
// ============================================

// Narxni "20,000 so'm" formatidan son ga o'tkazish
function parsePrice(priceStr) {
    if (priceStr === undefined || priceStr === null || priceStr === '') return 0;
    if (typeof priceStr === 'number') return Math.round(priceStr) || 0;
    const cleaned = String(priceStr).replace(/[^\d]/g, '');
    return parseInt(cleaned, 10) || 0;
}

// Narxni formatlash: 20000 -> "20,000 so'm" (ICU/til sozlamasiga bog'liq emas)
function formatPrice(amount) {
    return Number(amount || 0).toLocaleString('en-US') + " so'm";
}


// ============================================
// SERVER ISHGA TUSHIRISH
// ============================================

const PORT = process.env.PORT || 3001; // Default port 3001 to avoid conflict
const HOSTNAME = process.env.HOSTNAME || '0.0.0.0'; // Barcha tarmoqlar uchun

// Local IP ni olish funksiyasi
function getLocalIP() {
    const os = require('os');
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return 'localhost';
}

// Global xato ushlash middleware'i (asyncHandler orqali o'tkazilgan xatolar uchun).
// Admin panelga tushunarli JSON xato qaytaradi (KV yozuv xatosi kabilar).
app.use((err, req, res, next) => {
    console.error('❌ Server xatosi:', err.message);
    if (res.headersSent) {
        return next(err);
    }
    if (err.code === 'KV_WRITE_FAILED') {
        // Saqlanmagan o'zgarishlar xotirada qolib ketmasin — keyingi so'rov KV dan yangisini o'qiydi
        Object.keys(dataFreshAt).forEach(k => { dataFreshAt[k] = 0; });
        return res.status(503).json({ success: false, error: err.message, code: err.code });
    }
    res.status(500).json({ success: false, error: err.message || 'Server xatosi' });
});

// Export the app for Vercel
module.exports = app;

// Only start the server if running directly
if (require.main === module) {
    app.listen(PORT, HOSTNAME, () => {
        console.log('==========================================');
        console.log('🚀 Server ishga tushdi: http://localhost:' + PORT);
        console.log('🌐 Tarmoq uchun: http://' + getLocalIP() + ':' + PORT);
        console.log('🔐 Admin panel: http://localhost:' + PORT + '/admin');
        console.log('==========================================');
    });
}
