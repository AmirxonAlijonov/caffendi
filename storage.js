/**
 * Ma'lumotlarni saqlash qatlami (storage layer)
 * --------------------------------------------------
 * Vercel serverless funksiyalari read-only filesystem va ephemeral
 * (vaqtinchalik) instansiyalarga ega. Shuning uchun admin panelida
 * qilingan o'zgarishlar boshqa instansiyaga (asosiy saytga) o'tmaydi.
 *
 * Bu modul muammoni hal qiladi:
 *   - Agar Vercel KV (doimiy saqlash) sozlangan bo'lsa -> KV ishlatiladi
 *     (barcha instansiyalar uchun bitta manba).
 *   - Aks holda -> mahalliy fayl (lokal ishlab chiqish uchun).
 */

const fs = require('fs');
const path = require('path');

// ============================================
// DEFAULT (FALLBACK) MA'LUMOTLAR
// --------------------------------------------------
// Vercel serverless (lambda) muhitida loyiha papkasi read-only bo'ladi va
// `data/` papkasi nft tomonidan trace qilinmasa lambda ichida bo'lmaydi.
// Shuning uchun `data/menu.json` va `data/orders.json` ni `require` orqali
// chaqiramiz — bu nft ularni lambda ga qo'shishini TA'MINLAYDI va ularni
// fallback sifatida ishlatamiz (fayl/KV o'qib bo'lmasa ham sayt ishlaydi).
// ============================================
let defaultMenuData = { categories: {}, items: {} };
let defaultOrdersData = [];

try {
    defaultMenuData = require('./data/menu.json');
    console.log('✅ Default menu ma\'lumotlari yuklandi (fallback)');
} catch (e) {
    console.warn('⚠️ data/menu.json require qilinmadi:', e.message);
}

try {
    defaultOrdersData = require('./data/orders.json');
    if (!Array.isArray(defaultOrdersData)) defaultOrdersData = [];
} catch (e) {
    console.warn('⚠️ data/orders.json require qilinmadi:', e.message);
}

const dataDir = path.join(__dirname, 'data');
try {
    if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
    }
} catch (e) {
    // Vercel lambda da /var/task read-only bo'lishi mumkin — bu xato
    // butun modulni yuklanishini to'xtatmasligi kerak (aksi holda server
    // umuman ishga tushmaydi va barcha funksiyalar ishlamay qoladi).
    console.warn('⚠️ data papkasini yaratib bo\'lmadi (ehtimol read-only):', e.message);
}

const menuDataPath = path.join(dataDir, 'menu.json');
const ordersDataPath = path.join(dataDir, 'orders.json');
const settingsDataPath = path.join(dataDir, 'settings.json');

// ============================================
// Vercel KV ulanishi (faqat env o'zgaruvchilari mavjud bo'lsa)
// ============================================
let kv = null;
let kvEnabled = false;

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

// ============================================
// KALITLAR: har bir sayt o'z kalitlariga yozadi.
// Bir xil Upstash bazasini bir nechta sayt (masalan Al-safar va Caffendi) ulashsa ham
// menyu, buyurtmalar va sozlamalar aralashib ketmaydi.
// Kerak bo'lsa Vercel'da KV_PREFIX o'zgaruvchisi bilan almashtirish mumkin (masalan: KV_PREFIX=mening-saytim:).
// ============================================
const KV_PREFIX = process.env.KV_PREFIX !== undefined ? process.env.KV_PREFIX : 'caffendi:';
const KEY = { menu: KV_PREFIX + 'menu', orders: KV_PREFIX + 'orders', settings: KV_PREFIX + 'settings', health: KV_PREFIX + 'healthcheck' };

if (KV_URL && KV_TOKEN) {
    try {
        // @vercel/kv eskirgan (deprecated) — o'rniga Upstash Redis (API bir xil: get/set)
        const { Redis } = require('@upstash/redis');
        // retry: Upstash klienti standart holatda 5 marta qayta urinadi (bir necha soniya) — buyurtma kutib qolmasligi uchun kamaytirildi
        kv = new Redis({ url: KV_URL, token: KV_TOKEN, retry: { retries: 1, backoff: () => 150 } });
        kvEnabled = true;
        console.log('✅ Redis (KV) ulandi (doimiy saqlash faol)');
    } catch (e) {
        console.warn('⚠️ @upstash/redis paketi topilmadi, fayl saqlash ishlatiladi:', e.message);
    }
} else {
    if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
        console.error('⚠️⚠️ OGOHLANTIRISH: Vercel (production) muhitida KV env o\'zgaruvchilari topilmadi!');
        console.error('⚠️⚠️ Admin o\'zgarishlari saqlanmaydi (fayl tizimi vaqtinchalik/ephemeral). Vercel KV ni ulang!');
        console.error('⚠️⚠️ Qo\'llanma: KV_SETUP.md faylini o\'qing yoki Vercel Dashboard → Storage → KV yarating va loyihaga ulang.');
    } else {
        console.log('ℹ️ KV env o\'zgaruvchilari topilmadi - mahalliy fayl saqlash ishlatiladi');
    }
}

// ============================================
// YORDAMCHI FUNKTSIYALAR (fayl)
// ============================================

function readFileJSON(filePath, fallback) {
    try {
        if (fs.existsSync(filePath)) {
            return JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }
    } catch (e) {
        console.error('❌ Fayl o\'qish xatosi (' + filePath + '):', e.message);
    }
    return fallback;
}

function writeFileJSON(filePath, data) {
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
        return true;
    } catch (e) {
        // Vercel'da faylga yozish ruxsat etilmasligi mumkin - bu KV bilan to'ldiriladi
        console.error('❌ Faylga yozish xatosi (' + filePath + '):', e.message);
        return false;
    }
}

// Javob bermayotgan (osilib qolgan) KV so'rovi butun so'rovni kutib qoldirmasligi uchun
const KV_TIMEOUT_MS = Number(process.env.KV_TIMEOUT_MS) || 4000;
function kvT(promise) {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`KV timeout (${KV_TIMEOUT_MS}ms): javob kelmadi`)), KV_TIMEOUT_MS); })
    ]).finally(() => clearTimeout(timer));
}

// Vercel'da fayl tizimi faqat o'qish uchun: KV ulanmagan bo'lsa, o'zgarish hech qayerda saqlanmaydi.
// Avval bu holat jimgina "muvaffaqiyatli" ko'rinardi va o'zgarishlar server qayta ishga tushganda yo'qolardi.
const ON_VERCEL = !!process.env.VERCEL;
function noPersistenceError() {
    const err = new Error("Vercel'da saqlash bazasi (KV) ulanmagan — o'zgarish doimiy saqlanmaydi. Vercel → Storage → Upstash Redis ni (KV prefiksi bilan) loyihaga ulang va Redeploy qiling.");
    err.code = 'KV_WRITE_FAILED';
    return err;
}

// ============================================
// KV (Redis) XATOLARI
// ============================================
// Xatoning haqiqiy sababini (limit, token, tarmoq...) tushunarli ko'rsatish uchun.
function describeKvError(message) {
    const m = String(message || '');
    if (/max daily request limit|max requests limit|request limit|limit exceeded|quota/i.test(m)) {
        return "Upstash so'rov limiti tugagan (bepul tarifda kunlik/oylik limit bor). Ertaga qayta uriniladi yoki Upstash'da limitni oshiring.";
    }
    if (/NOPERM|no permission|read.?only|not allowed/i.test(m)) {
        return "KV_REST_API_TOKEN faqat o'qish uchun (read-only) token. Vercel'da to'liq KV_REST_API_TOKEN qiymatini qo'ying.";
    }
    if (/WRONGPASS|unauthorized|invalid token|invalid or missing|\b401\b|\b403\b/i.test(m)) {
        return "KV_REST_API_URL / KV_REST_API_TOKEN noto'g'ri yoki baza o'chirilgan. Vercel'da Storage'dan yangi Upstash Redis ulang.";
    }
    if (/max request size|payload|too large|\b413\b/i.test(m)) {
        return "Saqlanayotgan ma'lumot juda katta (Upstash chegarasi). Eski buyurtmalarni o'chiring.";
    }
    if (/ENOTFOUND|EAI_AGAIN|fetch failed|ECONN|ETIMEDOUT|timeout|network|getaddrinfo/i.test(m)) {
        return "Upstash bilan aloqa yo'q: KV_REST_API_URL noto'g'ri yoki baza o'chirilgan, yoki tarmoq muammosi.";
    }
    return null;
}

function kvWriteError(e) {
    const reason = describeKvError(e && e.message);
    const err = new Error('KV (Redis) ga saqlab bo\'lmadi: ' + (reason || (e && e.message) || 'noma\'lum xato'));
    err.code = 'KV_WRITE_FAILED';
    err.kvMessage = e && e.message;
    return err;
}

// Upstash bepul tarifida bitta so'rov ~1 MB bilan cheklangan. Buyurtmalar ro'yxati shundan oshmasligi uchun
// eng eskilarini (avval bajarilgan/bekor qilinganlarini) tashlaymiz.
const MAX_ORDERS_BYTES = 700 * 1024;
function trimOrders(orders) {
    let removed = 0;
    while (orders.length > 1 && JSON.stringify(orders).length > MAX_ORDERS_BYTES) {
        let idx = orders.findIndex(o => o && (o.status === 'completed' || o.status === 'cancelled'));
        if (idx === -1) idx = 0;
        orders.splice(idx, 1);
        removed++;
    }
    if (removed) console.warn(`⚠️ Buyurtmalar ro'yxati katta edi: ${removed} ta eng eski buyurtma tashlandi`);
    return removed;
}

// ============================================
// MENU MA'LUMOTLARI
// ============================================

async function loadMenuData(opts) {
    if (kvEnabled) {
        try {
            const data = await kvT(kv.get(KEY.menu));
            if (data) {
                console.log('✅ Menu KV dan yuklandi');
                return data;
            }
            // KV bo'sh - boshlang'ich ma'lumotni KV ga yozamiz (seed).
            // Fayl lambda da bo'lmasa ham bundled default ishlatiladi.
            const fileData = readFileJSON(menuDataPath, defaultMenuData);
            await kvT(kv.set(KEY.menu, fileData));
            console.log('✅ Menu boshlang\'ich ma\'lumotdan KV ga seed qilindi');
            return fileData;
        } catch (e) {
            if (opts && opts.strict) throw e; // so'rov paytida eski fayl ma'lumotini ishlatmaymiz
            console.error('❌ KV dan yuklash xatosi, fayl ishlatiladi:', e.message);
        }
    }
    const fileData = readFileJSON(menuDataPath, defaultMenuData);
    if (!fs.existsSync(menuDataPath)) {
        writeFileJSON(menuDataPath, fileData);
    }
    console.log('✅ Menu fayldan yuklandi');
    return fileData;
}

async function saveMenuData(data) {
    // Mahalliy faylga yozish (lokal ishlab chiqish uchun; Vercel'da xato bo'lsa e'tiborga olinmaydi)
    writeFileJSON(menuDataPath, data);
    if (!kvEnabled && ON_VERCEL) throw noPersistenceError();

    if (kvEnabled) {
        try {
            await kvT(kv.set(KEY.menu, data));
            console.log('✅ Menu KV ga saqlandi');
        } catch (e) {
            console.error('❌ Menu KV ga saqlash xatosi:', e.message);
            // Xatoni yuqoriga o'tkazamiz, shunda admin "muvaffaqiyat" deb
            // adashmaydi va haqiqiy xato haqida xabardor bo'ladi.
            throw kvWriteError(e);
        }
    }
}

// ============================================
// BUYURTMALAR MA'LUMOTLARI
// ============================================

async function loadOrdersData(opts) {
    if (kvEnabled) {
        try {
            const data = await kvT(kv.get(KEY.orders));
            if (data) {
                console.log('✅ Orders KV dan yuklandi');
                return data;
            }
            const fileData = readFileJSON(ordersDataPath, defaultOrdersData);
            await kvT(kv.set(KEY.orders, fileData));
            return fileData;
        } catch (e) {
            if (opts && opts.strict) throw e;
            console.error('❌ Orders KV xatosi, fayl ishlatiladi:', e.message);
        }
    }
    return readFileJSON(ordersDataPath, defaultOrdersData);
}

async function saveOrdersData(data) {
    if (Array.isArray(data)) trimOrders(data);
    writeFileJSON(ordersDataPath, data);
    if (!kvEnabled && ON_VERCEL) throw noPersistenceError();

    if (kvEnabled) {
        try {
            await kvT(kv.set(KEY.orders, data));
        } catch (e) {
            console.error('❌ Orders KV saqlash xatosi:', e.message);
            throw kvWriteError(e);
        }
    }
}

// ============================================
// SOZLAMALAR (admin paroli xeshi va h.k.)
// ============================================
const defaultSettings = { adminPasswordHash: null, passwordChangedAt: null };

async function loadSettings(opts) {
    if (kvEnabled) {
        try {
            const data = await kvT(kv.get(KEY.settings));
            if (data) return data;
            const fileData = readFileJSON(settingsDataPath, defaultSettings);
            await kvT(kv.set(KEY.settings, fileData));
            return fileData;
        } catch (e) {
            if (opts && opts.strict) throw e;
            console.error('❌ Settings KV xatosi, fayl ishlatiladi:', e.message);
        }
    }
    return readFileJSON(settingsDataPath, defaultSettings);
}

// Qaytaradi: true — saqlandi (doimiy), false — saqlab bo'lmadi (masalan Vercel'da KV yo'q)
async function saveSettings(data) {
    if (kvEnabled) {
        try {
            await kvT(kv.set(KEY.settings, data));
        } catch (e) {
            console.error('❌ Settings KV saqlash xatosi:', e.message);
            throw kvWriteError(e);
        }
        writeFileJSON(settingsDataPath, data);
        return true;
    }
    return writeFileJSON(settingsDataPath, data);
}

// KV ishlashini tekshirish (admin paneldagi "KV tekshirish" tugmasi uchun): yozadi, o'qiydi
async function kvPing() {
    if (!kvEnabled) return { enabled: false };
    const started = Date.now();
    try {
        const stamp = String(Date.now());
        await kvT(kv.set(KEY.health, stamp, { ex: 120 }));
        const back = await kvT(kv.get(KEY.health));
        if (String(back) !== stamp) throw new Error('yozilgan qiymat qaytib o\'qilmadi');
        return { enabled: true, ok: true, ms: Date.now() - started };
    } catch (e) {
        return { enabled: true, ok: false, ms: Date.now() - started, message: e.message, hint: describeKvError(e.message) };
    }
}

// Deploy bilan kelgan (fayldagi) standart menu: KV'dagi menuga yangi mahsulotlarni qo'shish uchun
function loadBundledMenu() {
    return readFileJSON(menuDataPath, null);
}

// Eski (umumiy) kalitdagi menyuni o'qish — faqat tiklash uchun. Hech narsa o'zgartirilmaydi.
async function peekLegacyMenu() {
    if (!kvEnabled) return null;
    return (await kvT(kv.get('menu'))) || null;
}

function loadOrdersFile() { return readFileJSON(ordersDataPath, []); }
function loadSettingsFile() { return readFileJSON(settingsDataPath, defaultSettings); }

module.exports = {
    loadOrdersFile,
    loadSettingsFile,
    loadBundledMenu,
    peekLegacyMenu,
    describeKvError,
    kvPing,
    loadSettings,
    saveSettings,
    loadMenuData,
    saveMenuData,
    loadOrdersData,
    saveOrdersData,
    kvEnabled
};
