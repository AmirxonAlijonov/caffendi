// Global o'zgaruvchilar
let currentCategory = 'salads';
let currentIndexCategory = 0;
let autoSlide;
let baseProductPrice = 0; // Asosiy mahsulot narxi saqlash uchun
let foodData = null; // API dan yuklangan ma'lumotlar
let menuLoaded = false;
const defaultCategories = {
    salads: { name: '🥗 Salatlar', icon: '🥗' },
    mains1: { name: '🍲 Suyuq ovqatlar', icon: '🍲' },
    mains2: { name: '🍖 Asosiy taomlar', icon: '🍖' },
    drinks: { name: '🥤 Ichimliklar', icon: '🥤' }
};
let menuCategories = defaultCategories; // admin qo'shgan/o'chirgan kategoriyalar shu yerga keladi
let lastMenuSignature = '';
let currentFoodInfo = null;      // modalda ochilgan mahsulot
let cartOrderClientId = null;    // savatdagi buyurtma uchun takrorlanmas ID (dublikatdan himoya)
let directOrderClientId = null;  // modaldan to'g'ridan-to'g'ri buyurtma uchun
let orderSubmitting = false;

// HTML uchun xavfsiz matn (admin kiritgan nom/rasm manzili sahifani buzmasligi uchun)
function escapeHtml(str) {
    return String(str === undefined || str === null ? '' : str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Taom/kategoriyaga mos zaxira rasm (foto yuklanmasa yoki bo'sh bo'lsa chiqadi)
function foodEmoji(title, category) {
    const t = String(title || '').toLowerCase();
    const rules = [
        [/manti|somsa/, '🥟'], [/shashlik|barbekyu|kabob/, '🍢'], [/tabaka|jo'ja|tovuq|kfs/, '🍗'],
        [/jiz|vag'ori|go'sht/, '🍖'], [/sho'rva|grechka|akroshka/, '🍲'], [/salat|salad/, '🥗'],
        [/choy|lipton|fuse/, '🍵'], [/qatiq|ayron/, '🥛'], [/limon/, '🍋'], [/sok/, '🧃'],
        [/suv|chortoq/, '💧'], [/cola|fanta|pepsi|sprite/, '🥤']
    ];
    for (const [re, e] of rules) if (re.test(t)) return e;
    return ({ salads: '🥗', mains1: '🍲', mains2: '🍖', drinks: '🥤' })[category]
        || (menuCategories[category] && menuCategories[category].icon) || '🍽️';
}
function fallbackImageFor(title, category) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 350"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
        + '<stop offset="0" stop-color="#fff3e0"/><stop offset="1" stop-color="#ffd9b0"/></linearGradient></defs>'
        + '<rect width="500" height="350" fill="url(#g)"/><text x="250" y="215" font-size="150" text-anchor="middle">'
        + foodEmoji(title, category) + '</text></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }

// Mavjud bo'lmagan (available:false) mahsulotlarni menudan olib tashlash
function normalizeMenuItems(items) {
    const out = {};
    for (const cat in items) {
        out[cat] = (Array.isArray(items[cat]) ? items[cat] : []).filter(i => i && i.available !== false);
    }
    return out;
}

// Modal elementlari
const modal = document.getElementById('fullscreenModal');

// ==================== LOKATSIYA VA SAVAT FUNKSIYALARI ====================
let userLocation = {
    address: '',
    latitude: null,
    longitude: null,
    deliveryAvailable: false
};

const SELF_SERVICE = "O'zi xizmat";
function isSelfService() { return userLocation.address === SELF_SERVICE; }

let cart = [];

// Ovqatlar ma'lumotlari - API dan yuklanadi
const defaultFoodData = {
    salads: [
        {
            title: "Chiroqchi Salati",
            description: "Yangi sabzavotlar, pyuresi, tuxum va maxsus french sousi bilan.",
            price: "20,000 so'm",
            image: ""
        },
        {
            title: "Sezer Salati",
            description: "Romsalat, parmesan, croutons va caesar sousi bilan.",
            price: "30,000 so'm",
            image: "/images/salads_1787820609681.jpg"
        },
        {
            title: "Svejiy Salat",
            description: "Yangi sabzavotlar: pomidor, bodring, ko'katlar va zaytun moyi.",
            price: "15,000 so'm",
            image: ""
        },
        {
            title: "Achchiq Chuchuk Salat",
            description: "Achchiq va shirin ta'mli salad: qizilmiya, cho'chqa, pomidor va maxsus sous.",
            price: "15,000 so'm",
            image: ""
        }
    ],
    mains1: [
        {
            title: "Qaynatma Sho'rva",
            description: "Go'shtni uzoq vaqt davomida qaynatib tayyorlangan to'qimali sho'rva.",
            price: "40,000 so'm",
            hasSizes: true,
            sizes: {
                "Butun": { price: 40000, desc: "Butun" },
                "Yarim": { price: 35000, desc: "Yarim" }
            },
            image: ""
        },
        {
            title: "Grechka",
            description: "Grechka yoki sovuq - go'sht va sabzavotlar bilan tayyorlangan mazali taom.",
            price: "40,000 so'm",
            hasSizes: true,
            sizes: {
                "Butun": { price: 40000, desc: "Butun" },
                "Yarim": { price: 35000, desc: "Yarim" }
            },
            image: "/images/main1_2.jpg"
        },
        {
            title: "Ko'za Sho'rva",
            description: "Ko'zada tayyorlangan go'sht va sabzavotli an'anaviy sho'rva.",
            price: "80,000 so'm",
            hasSizes: true,
            sizes: {
                "Butun": { price: 80000, desc: "Butun" },
                "Yarim": { price: 40000, desc: "Yarim" }
            },
            image: "/images/main1_3.jpg"
        },
        {
            title: "Tushonka Sho'rva",
            description: "Tushonka go'shtidan tayyorlangan mazali va to'qimali sho'rva. An'anaviy usulda pishiriladi.",
            price: "40,000 so'm",
            hasSizes: true,
            sizes: {
                "Butun": { price: 40000, desc: "Butun" },
                "Yarim": { price: 35000, desc: "Yarim" }
            },
            image: "/images/main1_4.jpg"
        }
    ],
    mains2: [
        {
            title: "Jiz",
            description: "Mol go'shtidan tayyorlangan mazali taom. Qiyma go'sht, piyoz va maxsus ziravorlar bilan.",
            price: "280,000 so'm",
            hasWeight: true,
            baseWeight: 1000,
            pricePerGram: 280,
            minWeight: 300,
            image: "/images/main2_1.jpg"
        },
        {
            title: "Tabaka",
            description: "Butun tovuqni yog'da press bilan bosib tayyorlangan shirali va mazali taom.",
            price: "60,000 so'm",
            hasSizes: true,
            sizes: {
                "Butun": { price: 60000, desc: "Butun tabaka" },
                "Yarim": { price: 35000, desc: "Yarim tabaka" }
            },
            image: ""
        },
        {
            title: "Jo'ja",
            description: "Mazali jo'ja go'shti. Turli xil ziravorlar bilan tayyorlangan.",
            price: "50,000 so'm",
            hasSizes: true,
            sizes: {
                "Butun": { price: 50000, desc: "Butun jo'ja" },
                "Yarim": { price: 40000, desc: "Yarim jo'ja" }
            },
            image: "/images/main2_3.jpg"
        },
        {
            title: "Vag'ori",
            description: "An'anaviy oshpazlik usulida tayyorlangan mazali Vag'ori taomi. Go'sht va sabzavotlar bilan pishiriladi.",
            price: "280,000 so'm",
            hasWeight: true,
            baseWeight: 1000,
            pricePerGram: 280,
            minWeight: 300,
            image: "/images/main2_4.jpg"
        },
        {
            title: "KFS",
            description: "Maxsus marinadlangan qovurilgan tovuq va qovurilgan kartoshka (fri) bilan. KFS - mashhur fast food taomi.",
            price: "80,000 so'm",
            hasWeight: true,
            baseWeight: 1000,
            pricePerGram: 80,
            minWeight: 300,
            image: "/images/main2_5.jpg"
        },
        {
            title: "Mol Go'shtli Barbekyu",
            description: "Mol go'shtini maxsus barbekyu sousi bilan grillda pishirilgan mazali taom.",
            price: "280,000 so'm",
            hasWeight: true,
            baseWeight: 1000,
            pricePerGram: 280,
            minWeight: 300,
            image: "/images/main2_6.jpg"
        },
        {
            title: "Tovuq Go'shtli Barbekyu",
            description: "Tovuq go'shtini maxsus barbekyu sousi bilan grillda pishirilgan mazali taom.",
            price: "60,000 so'm",
            hasWeight: true,
            baseWeight: 1000,
            pricePerGram: 60,
            minWeight: 300,
            image: "/images/main2_7.jpg"
        },
        {
            title: "Mol Go'shti Shashlik",
            description: "Maxsus marinadlangan mol go'shtidan tayyorlangan shirali shashlik. Uzun vaqt davomida kokilarda pishiriladi va ajoyib ta'mga ega bo'ladi.",
            price: "30,000 so'm",
            image: ""
        },
        {
            title: "Qo'y Go'shti Shashlik",
            description: "Maxsus marinadlangan qo'y go'shtidan tayyorlangan shirali shashlik. Uzun vaqt davomida kokilarda pishiriladi va ajoyib ta'mga ega bo'ladi.",
            price: "35,000 so'm",
            image: "/images/main2_9.jpg"
        },
        {
            title: "Qiyma (G'ijduvon) Shashlik",
            description: "G'ijduvon usulida tayyorlangan qiyma go'sht shashlik. Maxsus ziravorlar bilan marinadlangan va kokilarda pishirilgan mazali taom.",
            price: "27,500 so'm",
            image: "/images/main2_10.jpg"
        },
        {
            title: "Mol Go'shtli Qozon Kabob",
            description: "Qozonda pishirilgan mol go'shtli mazali kabob. Sabzavotlar va maxsus ziravorlar bilan.",
            price: "280,000 so'm",
            hasWeight: true,
            baseWeight: 1000,
            pricePerGram: 280,
            minWeight: 300,
            image: "/images/main2_11.jpg"
        },
        {
            title: "Qo'y Go'shtli Qozon Kabob",
            description: "Qozonda pishirilgan qo'y go'shtli mazali kabob. Sabzavotlar va maxsus ziravorlar bilan.",
            price: "280,000 so'm",
            hasWeight: true,
            baseWeight: 1000,
            pricePerGram: 280,
            minWeight: 300,
            image: "/images/main2_11.jpg"
        },
        {
            title: "Manti",
            description: "Go'sht va sabzavotlar bilan tayyorlangan an'anaviy O'zbek taomi. Bug'da pishiriladi.",
            price: "7,000 so'm",
            image: ""
        },
        {
            title: "Tandir Somsa",
            description: "Tandirda pishirilgan go'shtli an'anaviy somsa.",
            price: "15,000 so'm",
            image: "/images/main2_13.jpg"
        }
    ],
    mains: [],
    drinks: [
        {
            title: "Coca Cola",
            description: "Gazli ichimlik. Sovuq va tetiklashtiruvchi ichimlik.",
            price: "17,000 so'm",
            hasSizes: true,
            sizes: {
                "1.5l": { price: 17000, desc: "1.5 litr" },
                "1l": { price: 12000, desc: "1 litr" },
                "0.5l": { price: 8000, desc: "0.5 litr" }
            },
            image: "/images/drink_1.jpg"
        },
        {
            title: "Ko'k Choy",
            description: "Issiq yashil choy limon va asal bilan. Bu ichimlik sog'liq uchun juda foydali va tetiklashtiradi.",
            price: "3,000 so'm",
            image: "/images/drink_2.webp"
        },
        {
            title: "Fanta",
            description: "Gazli apelsinli ichimlik. Mashhur va tetiklashtiruvchi ichimlik.",
            price: "17,000 so'm",
            hasSizes: true,
            sizes: {
                "1.5l": { price: 17000, desc: "1.5 litr" },
                "1l": { price: 12000, desc: "1 litr" },
                "0.5l": { price: 8000, desc: "0.5 litr" }
            },
            image: "/images/drink_3.jpg"
        },
        {
            title: "Pepsi",
            description: "Gazli ichimlik. Mashhur va tetiklashtiruvchi ichimlik.",
            price: "17,000 so'm",
            hasSizes: true,
            sizes: {
                "1.5l": { price: 17000, desc: "1.5 litr" },
                "1l": { price: 12000, desc: "1 litr" },
                "0.5l": { price: 8000, desc: "0.5 litr" }
            },
            image: "/images/drink_4.jpg"
        },
        {
            title: "Qora Choy",
            description: "Issiq qora choy suty bilan. An'anaviy ichimlik.",
            price: "5,000 so'm",
            image: "/images/drink_5.jpg"
        },
        {
            title: "Limon Choy",
            description: "Maxsus tayyorlangan limonli choy - yangi limon va choy bilan tayyorlangan.",
            price: "20,000 so'm",
            image: ""
        },
        {
            title: "Sok",
            description: "Tabiiy meva sharbati - aralash mevalar.",
            price: "20,000 so'm",
            image: "/images/drink_7.png"
        },
        {
            title: "Sprite",
            description: "Gazli limonato ichimlik. Sovuq va tetiklashtiruvchi ichimlik.",
            price: "17,000 so'm",
            hasSizes: true,
            sizes: {
                "1.5l": { price: 17000, desc: "1.5 litr" },
                "1l": { price: 12000, desc: "1 litr" },
                "0.5l": { price: 8000, desc: "0.5 litr" }
            },
            image: "/images/drink_8.jpg"
        },
        {
            title: "Lipton",
            description: "Lipton choy. Issiq va sovuq variantlarda mavjud.",
            price: "12,000 so'm",
            image: "/images/drink_9.webp"
        },
        {
            title: "Fuse Tea",
            description: "Fuse Tea ichimligi. Turli xil ta'm variantlari.",
            price: "15,000 so'm",
            hasSizes: true,
            sizes: {
                "1.5l": { price: 15000, desc: "1.5 litr" },
                "1l": { price: 12000, desc: "1 litr" },
                "0.5l": { price: 8000, desc: "0.5 litr" }
            },
            image: "/images/drink_10.jpg"
        },
        {
            title: "Chortoq",
            description: "Chortoq ichimligi. Mazali va tetiklashtiruvchi ichimlik.",
            price: "15,000 so'm",
            image: "/images/drink_11.jpg"
        },
        {
            title: "Qatiq",
            description: "Qatiq. Yog'li va foydali ichimlik.",
            price: "5,000 so'm",
            image: ""
        },
        {
            title: "Gazli Suv",
            description: "Gazli suv. Tetiklashtiruvchi va sovuq ichimlik.",
            price: "5,000 so'm",
            hasSizes: true,
            sizes: {
                "1l": { price: 5000, desc: "1 litr" },
                "1.5l": { price: 6000, desc: "1.5 litr" }
            },
            image: "/images/drink_14.jpg"
        },
        {
            title: "Gazsiz Suv",
            description: "Gazsiz suv. Tabiiy va toza ichimlik.",
            price: "5,000 so'm",
            image: "/images/drink_15.jpg"
        },
        {
            title: "Ayron",
            description: "Ayron. Yog'li va tetiklashtiruvchi ichimlik.",
            price: "10,000 so'm",
            image: "/images/drink_16.jpg"
        },
        {
            title: "Akroshka",
            description: "Akroshka. Sut va gazli suv aralashmasi.",
            price: "12,000 so'm",
            image: "/images/drink_17.jpg"
        }
     ]
};

// ==================== MENU MA'LUMOTLARINI API DAN YUKLASH ====================

async function loadMenuData() {
    try {
        const response = await fetch(`${getApiUrl()}/api/menu`, { cache: 'no-store' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        if (data.items) {
            foodData = normalizeMenuItems(data.items);
            menuCategories = (data.categories && Object.keys(data.categories).length)
                ? data.categories
                : Object.fromEntries(Object.keys(foodData).map(k => [k, { name: k, icon: '🍽️' }]));
        } else if (data.salads || data.mains1 || data.mains2 || data.drinks) {
            foodData = normalizeMenuItems(data);
            menuCategories = defaultCategories;
        } else {
            throw new Error('menu formati noto\'g\'ri');
        }
        menuLoaded = true;
    } catch (error) {
        console.error('❌ Menu yuklash xatosi:', error);
        // Ilgari muvaffaqiyatli yuklangan menu bo'lsa, uni saqlab qolamiz (vaqtinchalik aloqa uzilishi)
        if (!menuLoaded) {
            foodData = defaultFoodData;
            menuCategories = defaultCategories;
        }
    }
    renderMenu();
    if (menuLoaded) pruneCart();
}

// Admin menudan o'chirgan yoki "mavjud emas" qilgan mahsulotlar savatdan ham olib tashlanadi
function pruneCart() {
    if (typeof cart === 'undefined' || !Array.isArray(cart) || cart.length === 0) return;
    const alive = new Set();
    Object.values(foodData || {}).forEach(list => (list || []).forEach(i => { if (i && i.id) alive.add(i.id); }));
    const before = cart.length;
    cart = cart.filter(c => !c.itemId || alive.has(c.itemId));
    if (cart.length !== before) {
        saveCart();
        updateCartBadge();
        if (typeof renderCartItems === 'function') renderCartItems();
        showNotification("Ba'zi mahsulotlar menudan olib tashlangani uchun savatdan chiqarildi");
    }
}

// ==================== MENUNI DINAMIK CHIZISH ====================
const FALLBACK_IMG = "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 300 200%22%3E%3Crect fill=%22%23f0f0f0%22 width=%22300%22 height=%22200%22/%3E%3Ctext fill=%22%23999%22 x=%2250%25%22 y=%2250%25%22 text-anchor=%22middle%22 dy=%22.3em%22 font-family=%22sans-serif%22 font-size=%2216%22%3ERasm yuklanmadi%3C/text%3E%3C/svg%3E";

function categoryTitle(cat) {
    const name = String((cat && cat.name) || '');
    const icon = String((cat && cat.icon) || '');
    return icon && !name.includes(icon) ? icon + ' ' + name : name;
}

function categoryFallbackImage(cat) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 350"><rect width="500" height="350" fill="#ffe0b2"/>'
        + '<text x="250" y="215" font-size="150" text-anchor="middle">' + ((cat && cat.icon) || '🍽️') + '</text></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

// Kategoriya kartalari va sahifalari menu ma'lumotidan (admin panel) dinamik yaratiladi:
// qo'shilgan kategoriya paydo bo'ladi, o'chirilgan yo'qoladi, bo'sh kategoriya yashiriladi.
function renderMenu() {
    if (!foodData) return;
    const grid = document.getElementById('categoryGrid');
    const pagesBox = document.getElementById('categoryPages');
    if (!grid || !pagesBox) return;

    const signature = JSON.stringify([menuCategories, foodData]);
    if (signature === lastMenuSignature) return; // o'zgarish yo'q — qayta chizmaymiz
    lastMenuSignature = signature;

    const activePage = document.querySelector('.category-page.active');
    const activeId = activePage ? activePage.id : null;

    const ids = Object.keys(menuCategories).filter(id => /^[A-Za-z0-9_-]+$/.test(id) && (foodData[id] || []).length > 0);

    grid.innerHTML = ids.length ? ids.map(id => {
        const cat = menuCategories[id];
        const title = escapeHtml(categoryTitle(cat));
        const fb = categoryFallbackImage(cat);
        return `
                <div class="category-card" onclick="openCategory('${id}')">
                    <img src="${escapeHtml(cat.image || '/images/cat-' + id + '.svg')}" alt="${title}" width="500" height="350" loading="eager" decoding="async"
                        onerror="this.onerror=null;this.src='${fb}'">
                    <div class="category-overlay">
                        <h2>${title}</h2>
                    </div>
                </div>`;
    }).join('') : '<p style="text-align:center;color:#888;padding:30px;grid-column:1/-1;">Hozircha menu bo\'sh</p>';

    pagesBox.innerHTML = ids.map(id => {
        const cat = menuCategories[id];
        const cards = (foodData[id] || []).map((item, index) => {
            const fb = fallbackImageFor(item.title, id);
            const img = escapeHtml(item.image || fb);
            const title = escapeHtml(item.title || '');
            return `
                <div class="mobile-card" data-category="${id}" data-index="${index}" onclick="openMobileCard('${id}', ${index})">
                    <img src="${img}" alt="${title}" width="500" height="350" loading="lazy"
                        onerror="this.onerror=null;this.src='${fb}'">
                    <div class="info">
                        <h2>${title}</h2>
                        <span class="price"
                            onclick="event.stopPropagation(); openMobileCard('${id}', ${index})">Buyurtma
                            Berish</span>
                    </div>
                </div>`;
        }).join('');
        return `
    <div class="slider-wrapper category-page" id="${id}Page">
        <div class="menu-container">
            <h1 class="menu-title">${escapeHtml(categoryTitle(cat))}</h1>
            <div class="mobile-cards-container" id="cards-${id}">${cards}</div>
        </div>
        <button class="back-btn" onclick="showMainPage()" aria-label="Kategoriyalarga qaytish">← Orqaga</button>
    </div>`;
    }).join('');

    // Foydalanuvchi ochib turgan bo'lim bo'lsa, u saqlanadi; o'chirilgan bo'lsa, bosh sahifaga qaytamiz
    if (activeId) {
        const again = document.getElementById(activeId);
        if (again) {
            again.classList.add('active');
        } else {
            document.getElementById('mainPage').classList.add('active');
        }
    }
    syncCategoryView();
}

function getApiUrl() {
    if (window.location.origin && window.location.origin !== 'null' && window.location.origin !== 'file://') {
        return window.location.origin;
    }
    return 'http://localhost:3001';
}

// ==================== BO'LIMNI OCHISH FUNKSIYASI ====================

// Initialize foodData with defaults
foodData = defaultFoodData;

// Load menu data from API on page load
loadMenuData();
function openCategory(category) {
    const page = document.getElementById(category + 'Page');
    if (!page) { showMainPage(); return; }

    // Hamma sahifalarni yashirish
    document.getElementById('mainPage').classList.remove('active');
    document.querySelectorAll('.category-page').forEach(p => p.classList.remove('active'));

    // Tanlangan sahifani ko'rsatish
    page.classList.add('active');
    page.scrollTop = 0;

    // Joriy bo'limni saqlash
    currentCategory = category;
    currentIndexCategory = 0;

    syncCategoryView();
    // Telefonning "orqaga" tugmasi ham kategoriyalarga qaytarishi uchun
    try {
        if (!(history.state && history.state.view === 'category')) history.pushState({ view: 'category' }, '');
    } catch (e) { /* history mavjud emas */ }
}

// Kategoriya ochiq bo'lsa, bosh sahifa yashiriladi (mahsulotlar butun ekranda ko'rinadi)
function syncCategoryView() {
    document.body.classList.toggle('in-category', !!document.querySelector('.category-page.active'));
}

// Bosh sahifani ko'rsatish
function showMainPage(fromPop) {
    document.querySelectorAll('.category-page').forEach(p => p.classList.remove('active'));
    document.getElementById('mainPage').classList.add('active');
    syncCategoryView();
    // Tugma/logo orqali qaytilganda tarix yozuvini ham ortga qaytaramiz
    if (fromPop !== true) {
        try { if (history.state && history.state.view === 'category') history.back(); } catch (e) { /* ignore */ }
    }
}
window.addEventListener('popstate', () => {
    if (document.querySelector('.category-page.active')) showMainPage(true);
});

// Slaydni ko'rsatish funksiyasi (category uchun)
function showSlideCategory(index) {
    const page = document.getElementById(currentCategory + 'Page');
    if (!page) return;
    const slides = page.querySelectorAll('.slide');
    const thumbs = page.querySelectorAll('.thumb');
    if (!slides.length) return;

    // Barcha slaydlarni va kichik rasmlarni o'chirish
    slides.forEach(slide => slide.classList.remove('active'));
    thumbs.forEach(thumb => thumb.classList.remove('active'));

    // Tanlanganini ko'rsatish
    if (slides[index]) slides[index].classList.add('active');
    if (thumbs[index]) thumbs[index].classList.add('active');
    currentIndexCategory = index;
}

// Foydalanuvchi slaydni tanlash (category uchun)
function currentSlideCategory(index, category) {
    if (category === currentCategory) {
        showSlideCategory(index);
        resetAutoSlideCategory();
    }
}

// Avtomatik aylanish funksiyasi (category uchun)
function startAutoSlideCategory() {
    autoSlide = setInterval(() => {
        const items = foodData[currentCategory] || [];
        if (items.length === 0) return;
        currentIndexCategory = (currentIndexCategory + 1) % items.length;
        showSlideCategory(currentIndexCategory);
    }, 4000);
}

// Avtomatik aylanishni to'xtatish va qayta ishga tushirish
function resetAutoSlideCategory() {
    clearInterval(autoSlide);
    startAutoSlideCategory();
}

// Fullscreen modalni ochish
function openFullscreen(category) {
    const items = foodData[category];
    const foodInfo = items[currentIndexCategory];
    currentFoodInfo = foodInfo;
    directOrderClientId = null;

    // Modal ma'lumotlarini to'ldirish
    const modalImg = document.getElementById('modalImg');
    modalImg.src = foodInfo.image || fallbackImageFor(foodInfo.title, category);
    modalImg.alt = foodInfo.title;
    // Image error handling - show fallback
    modalImg.onerror = function () { this.onerror = null; this.src = fallbackImageFor(foodInfo.title, category); };
    document.getElementById('modalTitle').textContent = foodInfo.title;
    setModalDesc(foodInfo.description);
    document.getElementById('modalPrice').textContent = foodInfo.price;
    document.getElementById('modalPrice').dataset.basePrice = foodInfo.price;

    // Asosiy narxni global o'zgaruvchida saqlash
    baseProductPrice = parseInt(foodInfo.price.replace(/[^0-9]/g, ''));

    // Size selectionni ko'rsatish yoki yashirish
    const sizeContainer = document.getElementById('sizeSelectContainer');
    const weightContainer = document.getElementById('weightSelectContainer');

    if (foodInfo.hasSizes && sizeContainer) {
        sizeContainer.style.display = 'flex';
        if (weightContainer) weightContainer.style.display = 'none';
        // Default tanlov: birinchi hajm
        const firstSizeKey = Object.keys(foodInfo.sizes)[0];
        selectSize(firstSizeKey, foodInfo);
    } else if (foodInfo.hasWeight && weightContainer) {
        if (sizeContainer) sizeContainer.style.display = 'none';
        weightContainer.style.display = 'flex';
        // Default og'irlik
        setDefaultWeight(foodInfo);
    } else {
        if (sizeContainer) sizeContainer.style.display = 'none';
        if (weightContainer) weightContainer.style.display = 'none';
    }

    // Miqdorni 1 ga qaytarish
    const quantityInput = document.getElementById('modalQuantity');
    if (quantityInput) {
        quantityInput.value = 1;
    }

    // Modalni ko'rsatish
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Avtomatik aylanishni to'xtatish
    clearInterval(autoSlide);
}

// Mobile cardni ochish funksiyasi
function openMobileCard(category, index) {
    const items = foodData[category];
    const foodInfo = items[index];
    currentFoodInfo = foodInfo;
    directOrderClientId = null;

    // Modal ma'lumotlarini to'ldirish
    const modalImg = document.getElementById('modalImg');
    modalImg.src = foodInfo.image || fallbackImageFor(foodInfo.title, category);
    modalImg.alt = foodInfo.title;
    // Image error handling - show fallback
    modalImg.onerror = function () { this.onerror = null; this.src = fallbackImageFor(foodInfo.title, category); };
    document.getElementById('modalTitle').textContent = foodInfo.title;
    setModalDesc(foodInfo.description);
    document.getElementById('modalPrice').textContent = foodInfo.price;
    document.getElementById('modalPrice').dataset.basePrice = foodInfo.price;

    // Asosiy narxni global o'zgaruvchida saqlash
    baseProductPrice = parseInt(foodInfo.price.replace(/[^0-9]/g, ''));

    // Size selectionni ko'rsatish yoki yashirish
    const sizeContainer = document.getElementById('sizeSelectContainer');
    const weightContainer = document.getElementById('weightSelectContainer');

    if (foodInfo.hasSizes && sizeContainer) {
        sizeContainer.style.display = 'flex';
        if (weightContainer) weightContainer.style.display = 'none';
        // Default tanlov: birinchi hajm
        const firstSizeKey = Object.keys(foodInfo.sizes)[0];
        selectSize(firstSizeKey, foodInfo);
        // Size tugmalarini yangilash
        updateSizeButtons(foodInfo);
    } else if (foodInfo.hasWeight && weightContainer) {
        if (sizeContainer) sizeContainer.style.display = 'none';
        weightContainer.style.display = 'flex';
        // Default hajm
        setDefaultWeight(foodInfo);
    } else {
        if (sizeContainer) sizeContainer.style.display = 'none';
        if (weightContainer) weightContainer.style.display = 'none';
    }

    // Miqdorni 1 ga qaytarish
    const quantityInput = document.getElementById('modalQuantity');
    if (quantityInput) {
        quantityInput.value = 1;
    }

    // Modalni ko'rsatish
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Joriy indeksni yangilash
    currentCategory = category;
    currentIndexCategory = index;
}

// Fullscreen modalni yopish
function closeFullscreen() {
    modal.classList.remove('active');
    document.body.style.overflow = '';

    // Miqdorni 1 ga qaytarish
    const quantityInput = document.getElementById('modalQuantity');
    if (quantityInput) {
        quantityInput.value = 1;
    }

    // Asosiy narxni tiklash (keyinchalik ishlatish uchun)
    baseProductPrice = 0;
}

// Miqdor o'zgartirish funksiyasi
function changeQuantity(delta) {
    const quantityInput = document.getElementById('modalQuantity');
    let currentValue = parseInt(quantityInput.value) || 1;
    let newValue = currentValue + delta;

    // Minimal qiymat 1
    if (newValue < 1) newValue = 1;
    // Maksimal qiymat 99
    if (newValue > 99) newValue = 99;

    quantityInput.value = newValue;

    // Narxni yangilash
    updateModalPrice();
}

// Hajm (size) tanlash funksiyasi
function selectSize(size, foodInfo) {
    if (!foodInfo && currentFoodInfo) foodInfo = currentFoodInfo;
    // Avval joriy itemni topish (agar foodInfo berilmagan bo'lsa)
    if (!foodInfo) {
        // currentCategory va currentIndexCategory dan olishga harakat qilamiz
        if (currentCategory && foodData[currentCategory] && foodData[currentCategory][currentIndexCategory]) {
            foodInfo = foodData[currentCategory][currentIndexCategory];
        }
        // Agar topilmasa, title bo'yicha izlaymiz
        if (!foodInfo) {
            const title = document.getElementById('modalTitle').textContent;
            for (const cat in foodData) {
                const found = foodData[cat].find(item => item.title === title);
                if (found) {
                    foodInfo = found;
                    break;
                }
            }
        }
    }

    // Size container ni ko'rsatish
    const sizeContainer = document.getElementById('sizeSelectContainer');
    if (sizeContainer) {
        if (foodInfo && foodInfo.hasSizes) {
            sizeContainer.style.display = 'flex';
        } else {
            sizeContainer.style.display = 'none';
            return;
        }
    }

    if (!foodInfo || !foodInfo.hasSizes || !foodInfo.sizes) {
        return;
    }

    const sizeData = foodInfo.sizes[size];
    if (!sizeData) {
        return;
    }

    // Base pricer yangilash
    baseProductPrice = sizeData.price;

    // Tugmalarni yangilash
    const buttons = document.querySelectorAll('.size-btn');
    buttons.forEach(btn => {
        if (btn.dataset.size === size) {
            btn.classList.add('selected');
        } else {
            btn.classList.remove('selected');
        }
    });

    // Narxni yangilash
    updateModalPrice();
}

// Size tugmalarini yangilash funksiyasi
function updateSizeButtons(foodInfo) {
    if (!foodInfo || !foodInfo.hasSizes || !foodInfo.sizes) {
        return;
    }

    const sizeContainer = document.getElementById('sizeSelectContainer');
    if (!sizeContainer) {
        return;
    }

    const sizeOptions = sizeContainer.querySelector('.size-options');
    if (!sizeOptions) {
        return;
    }

    // Eski tugmalarni tozalash
    sizeOptions.innerHTML = '';

    // Yangi tugmalarni yaratish
    Object.entries(foodInfo.sizes).forEach(([key, data]) => {
        const btn = document.createElement('button');
        btn.className = 'size-btn';
        btn.dataset.size = key;
        btn.textContent = `${data.desc} - ${fmtNum(data.price)} so'm`;
        btn.onclick = () => selectSize(key, foodInfo);
        sizeOptions.appendChild(btn);
    });
}

// Modaldagi tanlovni (hajm / og'irlik / miqdor) va BIRLIK narxini hisoblaydi.
// Ilgari buyurtma "og'irlik"ni hisobga olmasdi, hajm (Butun/Yarim) buyurtmaga qo'shilmasdi.
function getModalSelection() {
    const info = currentFoodInfo;
    const qtyInput = document.getElementById('modalQuantity');
    const quantity = parseInt(qtyInput ? qtyInput.value : 1, 10);
    const sel = {
        itemId: info && info.id ? info.id : null,
        title: document.getElementById('modalTitle').textContent,
        quantity, size: null, weight: null, variant: '', unitPrice: 0, error: null
    };
    if (isNaN(quantity) || quantity < 1) sel.error = 'Miqdorni faqat musbat sonlarda kiriting.';
    else if (quantity > 99) sel.error = 'Miqdor 99 dan oshmasligi kerak.';

    if (info && info.hasSizes && info.sizes && Object.keys(info.sizes).length) {
        const btn = document.querySelector('.size-btn.selected');
        const key = btn && info.sizes[btn.dataset.size] ? btn.dataset.size : Object.keys(info.sizes)[0];
        sel.size = key;
        sel.variant = info.sizes[key].desc || key;
        sel.unitPrice = Number(info.sizes[key].price) || 0;
    } else if (info && info.hasWeight && info.pricePerGram) {
        const weight = parseInt(document.getElementById('modalWeight').value, 10);
        const min = parseInt(info.minWeight, 10) || 100;
        if (isNaN(weight) || weight < min) sel.error = sel.error || ("Og'irlik kamida " + min + " gramm bo'lishi kerak.");
        sel.weight = isNaN(weight) ? 0 : weight;
        sel.variant = sel.weight + ' g';
        sel.unitPrice = Math.round(sel.weight * Number(info.pricePerGram));
    } else {
        const el = document.getElementById('modalPrice');
        sel.unitPrice = parsePrice(info ? info.price : (el && el.dataset.basePrice) || '');
    }
    return sel;
}

// Modal narxini yangilash
function updateModalPrice() {
    const sel = getModalSelection();
    const qty = (isNaN(sel.quantity) || sel.quantity < 1) ? 1 : sel.quantity;
    document.getElementById('modalPrice').textContent = fmtNum(sel.unitPrice * qty) + " so'm";
}

// Default hajmni o'rnatish
function setDefaultWeight(foodInfo) {
    const weightInput = document.getElementById('modalWeight');
    if (weightInput && foodInfo && foodInfo.baseWeight) {
        weightInput.value = foodInfo.baseWeight;
    }
    updateModalPrice();
}

// Og'irlik o'zgartirganda narxni yangilash
function updateWeightPrice() {
    updateModalPrice();
}



// ============================================
// BUYURTMA YUBORISH
// ============================================
const ORDER_QUEUE_KEY = 'alsafar_order_queue';

function newClientOrderId() {
    if (window.crypto && crypto.randomUUID) return 'o-' + crypto.randomUUID();
    return 'o-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function parseLocationFields(locationInfo) {
    const out = { tableNumber: null, kabinaNumber: null, tabchaNumber: null, divanNumber: null, address: null, selfService: false };
    if (locationInfo === SELF_SERVICE) { out.selfService = true; out.phone = userLocation.phone || null; return out; }
    if (locationInfo.includes('Stol raqami:')) out.tableNumber = locationInfo.replace('Stol raqami:', '').trim();
    else if (locationInfo.includes('Kabina raqami:')) out.kabinaNumber = locationInfo.replace('Kabina raqami:', '').trim();
    else if (locationInfo.includes('Tabchan raqami:')) out.tabchaNumber = locationInfo.replace('Tabchan raqami:', '').trim();
    else if (locationInfo.includes('Divan raqami:')) out.divanNumber = locationInfo.replace('Divan raqami:', '').trim();
    else out.address = locationInfo;
    return out;
}

// price = BIRLIK narxi (ilgari jami narx yuborilib, server uni yana miqdorga ko'paytirardi)
function orderItemFromSelection(sel) {
    return {
        itemId: sel.itemId, product: sel.title, size: sel.size, weight: sel.weight,
        variant: sel.variant, quantity: sel.quantity, price: fmtNum(sel.unitPrice) + " so'm"
    };
}
function orderItemFromCart(c) {
    return {
        itemId: c.itemId || null, product: c.title, size: c.size || null, weight: c.weight || null,
        variant: c.variant || '', quantity: c.quantity, price: c.price
    };
}

// Serverga yuborish. Natija: {ok, data} | {ok:false, network:true} | {ok:false, error, status}
async function postOrder(orderData) {
    let response;
    try {
        response = await fetch(getApiUrl() + '/api/order', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(orderData)
        });
    } catch (e) {
        return { ok: false, network: true, error: "Internet bilan aloqa yo'q" };
    }
    let data = null;
    try { data = await response.json(); } catch (e) { /* bo'sh javob */ }
    if (response.ok && data && data.success) return { ok: true, data };
    // Service Worker tarmoq uzilganda bo'sh 502 qaytaradi
    const emptyGateway = response.status === 502 && !data;
    return {
        ok: false, status: response.status, network: emptyGateway,
        error: ((data && data.error) || ('Server xatosi (' + response.status + ')')) + (data && data.code ? ' [' + data.code + ']' : '') + (data && data.detail && /[?&]debug/.test(location.search) ? ' — ' + data.detail : ''), data
    };
}

function setOrderButtons(busy) {
    ['orderBtn', 'checkoutBtn'].forEach(id => {
        const b = document.getElementById(id);
        if (!b) return;
        b.disabled = busy;
        b.textContent = busy ? '⏳ Yuborilmoqda...' : '📦 Buyurtma berish';
    });
}

// Modaldan to'g'ridan-to'g'ri buyurtma
async function submitOrder() {
    if (orderSubmitting) return;
    const sel = getModalSelection();
    if (sel.error) { showToast('❌ Xato!', sel.error, '#e74c3c'); return; }
    if (!userLocation.address) { showToast('❌ Xato!', 'Iltimos, avval joylashuvni tanlang!', '#e74c3c'); return; }

    const loc = parseLocationFields(userLocation.address);
    if (!directOrderClientId) directOrderClientId = newClientOrderId();
    const orderData = {
        clientOrderId: directOrderClientId,
        items: [orderItemFromSelection(sel)],
        ...loc,
        timestamp: new Date().toISOString()
    };
    const total = sel.unitPrice * sel.quantity;
    const name = sel.variant ? sel.title + ' (' + sel.variant + ')' : sel.title;

    orderSubmitting = true; setOrderButtons(true);
    const result = await postOrder(orderData);
    orderSubmitting = false; setOrderButtons(false);

    if (result.ok) {
        directOrderClientId = null;
        closeFullscreen();
        const where = loc.divanNumber ? 'Divan: ' + loc.divanNumber : loc.tabchaNumber ? 'Tabchan: ' + loc.tabchaNumber : loc.kabinaNumber ? 'Kabina: ' + loc.kabinaNumber
            : loc.tableNumber ? 'Stol: ' + loc.tableNumber : loc.selfService ? "O'zi xizmat (olib ketish)" : 'Manzil: ' + loc.address;
        showToast('✅ Buyurtmangiz qabul qilindi!', `🎉 Buyurtmangiz muvaffaqiyatli yuborildi!\n\n📦 Mahsulot: ${name}\n📊 Miqdor: ${sel.quantity}\n💰 Mahsulot narxi: ${fmtNum(total)} so'm\n📍 ${where}${pickupPhoneNote(loc)}\n\n✨ Rahmat!`, '#27ae60', '🎉');
    } else if (result.network) {
        saveOrderToQueue(orderData);
        directOrderClientId = null;
        closeFullscreen();
        showToast('📱 Internet yo\'q!', 'Buyurtmangiz saqlandi va internet tiklanganda avtomatik yuboriladi.', '#e67e22');
    } else {
        // Modal ochiq qoladi: qayta bosilsa o'sha clientOrderId ishlatiladi (dublikat bo'lmaydi)
        showToast('⚠️ Buyurtma yuborilmadi', result.error, '#e74c3c');
    }
}

// ============================================
// OFFLINE BUYURTMA QUEUE FUNKTSIYALARI
// ============================================
function getOrderQueue() {
    try {
        const queue = localStorage.getItem(ORDER_QUEUE_KEY);
        return queue ? JSON.parse(queue) : [];
    } catch (error) {
        console.error('Queue olish xatosi:', error);
        return [];
    }
}

function setOrderQueue(queue) {
    try { localStorage.setItem(ORDER_QUEUE_KEY, JSON.stringify(queue)); } catch (e) { console.error('Queue saqlash xatosi:', e); }
}

function saveOrderToQueue(orderData) {
    if (!orderData.clientOrderId) orderData.clientOrderId = newClientOrderId();
    const queue = getOrderQueue();
    queue.push(orderData);
    setOrderQueue(queue);
    scheduleQueueRetry();
}

let queueProcessing = false;
let queueTimer = null;
function scheduleQueueRetry() {
    if (queueTimer || getOrderQueue().length === 0) return;
    queueTimer = setTimeout(() => { queueTimer = null; processOrderQueue(); }, 30000);
}

// ILGARI: bu funksiya cheksiz aylanib, bir xil buyurtmani qayta-qayta yuborishi mumkin edi.
async function processOrderQueue() {
    if (queueProcessing) return;
    const queue = getOrderQueue();
    if (queue.length === 0) return;
    queueProcessing = true;

    const remaining = [];
    let sent = 0;
    for (const order of queue) {
        if (!order.clientOrderId) order.clientOrderId = newClientOrderId();
        const r = await postOrder(order);
        if (r.ok) {
            sent++;
        } else if (r.network || (r.status && r.status >= 500)) {
            remaining.push(order); // keyinroq qayta uriniladi
        } else {
            showToast('⚠️ Offline buyurtma rad etildi', r.error, '#e74c3c'); // masalan, mahsulot tugagan
        }
    }
    setOrderQueue(remaining);
    queueProcessing = false;

    if (sent > 0) showToast('✅ Buyurtmalar yuborildi!', `Saqlangan ${sent} ta buyurtma yuborildi!`, '#27ae60');
    if (remaining.length > 0) scheduleQueueRetry();
}

window.addEventListener('online', () => { processOrderQueue(); });
window.addEventListener('load', () => { if (navigator.onLine) processOrderQueue(); });

// ============================================
// BILDIRISHNOMA FUNKTSIYASI
// ============================================

function showToast(title, message, color, icon = null) {
    const notification = document.createElement('div');
    notification.className = 'toast';
    notification.style.borderLeft = `5px solid ${color}`;
    const displayIcon = icon || title.split(' ')[0];
    notification.innerHTML = `
        <span class="toast-close" onclick="this.parentElement.remove()">&times;</span>
        <div class="toast-icon">${displayIcon}</div>
        <div class="toast-content">
            <h3>${title.split(' ').slice(1).join(' ')}</h3>
            <p style="white-space: pre-line;">${message}</p>
        </div>
    `;

    document.body.appendChild(notification);

    // Show the notification with animation
    setTimeout(() => {
        notification.classList.add('show');
    }, 100);

    // 5 soniyadan so'ng bildirishnomani olib tashlash
    setTimeout(() => {
        notification.classList.add('toast-hide');
        setTimeout(() => {
            notification.remove();
        }, 500);
    }, 5000);
}

// Buyurtma berish funksiyasi
function orderFood() {
    alert('📞 Operatorlarimiz siz bilan tez orada bog\'lanishadi!\n\nIltimos, telefon raqamingizni kuting.');
    closeFullscreen();
}

// Klaviatura bilan boshqarish
document.addEventListener('keydown', (e) => {
    if (modal.classList.contains('active')) {
        if (e.key === 'Escape') {
            closeFullscreen();
        }
    } else {
        if (e.key === 'Enter') {
            openFullscreen(currentCategory);
        }
    }
});

// Modalni tashqarida bosganda yopish
modal.addEventListener('click', (e) => {
    if (e.target === modal) {
        closeFullscreen();
    }
});

// ==================== LOKATSIYA FUNKSIYALARI ====================






// Telefonda 100vh brauzer panellarini ham o'z ichiga oladi, shuning uchun oynalarning pastki qismi
// (masalan "Saqlash" tugmasi) panel ostida qolib ketadi. Haqiqiy ko'rinadigan balandlikni o'lchaymiz.
function syncAppHeight() {
    const h = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    document.documentElement.style.setProperty('--app-h', Math.round(h) + 'px');
}
syncAppHeight();
window.addEventListener('resize', syncAppHeight);
window.addEventListener('orientationchange', syncAppHeight);
if (window.visualViewport) window.visualViewport.addEventListener('resize', syncAppHeight);

// ==================== JOYLASHUV (admin paneldan boshqariladi) ====================
const DEFAULT_LOCATIONS = {
    stol:   { enabled: true, label: 'Stol', max: 18 },
    kabina: { enabled: true, label: 'Kabina', max: 3 },
    tabcha: { enabled: true, label: 'Tabchan (karavot)', max: 3 },
    divan:  { enabled: true, label: 'Divan', max: 4 },
    self:   { enabled: true, label: "O'zi xizmat (olib ketish)", noFee: true }
};
const LOC_ICONS = { stol: '🍽️', kabina: '🚪', tabcha: '🛏️', divan: '🛋️', self: '🚶' };
const LOC_PREFIX = { stol: 'Stol raqami: ', kabina: 'Kabina raqami: ', tabcha: 'Tabchan raqami: ', divan: 'Divan raqami: ' };
let locationConfig = DEFAULT_LOCATIONS;
let selectedLocType = null;

function selfNoFee() { return isSelfService() && locationConfig.self && locationConfig.self.noFee !== false; }

async function loadLocationConfig() {
    try {
        const r = await fetch(getApiUrl() + '/api/locations', { cache: 'no-store' });
        if (r.ok) {
            const d = await r.json();
            if (d && d.stol && d.self) locationConfig = d;
        }
    } catch (e) { console.warn('Joylashuv sozlamalari yuklanmadi, standart qiymatlar ishlatiladi'); }
    // Admin ilgari tanlangan turni o'chirgan bo'lsa, tanlov bekor qilinadi
    const cur = currentLocationKey();
    if (cur && !locationConfig[cur].enabled) userLocation.address = '';
    updateLocationChips();
}

// ---- Telefon raqami (o'zi olib ketish uchun) ----
const PHONE_KEY = 'alsafar_phone';
function fmtPhoneDigits(d) {
    d = String(d || '').replace(/\D/g, '').slice(0, 9);
    return [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' ');
}
function phoneDigitsOnly() {
    let d = String(document.getElementById('locPhone').value || '').replace(/\D/g, '');
    if (d.length > 9 && d.startsWith('998')) d = d.slice(3);   // +998... qo'yib yuborilsa
    return d.slice(0, 9);
}
function formatLocPhone() {
    const input = document.getElementById('locPhone');
    input.value = fmtPhoneDigits(phoneDigitsOnly());
    document.getElementById('locError').textContent = '';
}
function savedPhoneDigits() {
    if (userLocation.phone) return userLocation.phone.slice(3);
    try { const v = localStorage.getItem(PHONE_KEY); return /^998\d{9}$/.test(v || '') ? v.slice(3) : ''; } catch (e) { return ''; }
}
// Buyurtma qabul qilingandan keyin mijozga eslatma matni
function pickupPhoneNote(loc) {
    return (loc && loc.selfService && loc.phone)
        ? "\n\n📞 Buyurtmani olishga kelganingizda shu raqamni ayting: +998 " + fmtPhoneDigits(String(loc.phone).slice(3))
        : '';
}

function currentLocationKey() {
    if (!userLocation.address) return null;
    if (isSelfService()) return 'self';
    return Object.keys(LOC_PREFIX).find(k => userLocation.address.startsWith(LOC_PREFIX[k])) || null;
}

function describeLocation() {
    const key = currentLocationKey();
    if (!key) return 'Joyni tanlang';
    if (key === 'self') return locationConfig.self.label + (userLocation.phone ? ' · +998 ' + fmtPhoneDigits(userLocation.phone.slice(3)) : '');
    return locationConfig[key].label + ' ' + userLocation.address.slice(LOC_PREFIX[key].length);
}

function updateLocationChips() {
    const t = describeLocation();
    ['heroLocText', 'cartLocText'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = t; });
    const chip = document.getElementById('heroLocChip');
    if (chip) chip.textContent = locationConfig.self.enabled ? "📍 Joylashuvni tanlang yoki o'zingiz xizmat qiling" : '📍 Joylashuvni tanlang';
    document.querySelectorAll('.hero-loc, .cart-loc').forEach(b => b.classList.toggle('is-set', !!userLocation.address));
}

function renderLocationOptions() {
    const box = document.getElementById('locOptions');
    if (!box) return;
    const keys = Object.keys(locationConfig).filter(k => locationConfig[k].enabled);
    box.innerHTML = keys.map(k => {
        const c = locationConfig[k];
        const sub = k === 'self' ? (c.noFee !== false ? "Xizmat haqi yo'q" : 'Olib ketish') : '1–' + c.max;
        return '<button type="button" class="loc-tile" data-key="' + k + '" onclick="selectLocType(\'' + k + '\')">' +
            '<span class="loc-ico">' + LOC_ICONS[k] + '</span><span class="loc-name">' + escapeHtml(c.label) + '</span><small>' + escapeHtml(sub) + '</small></button>';
    }).join('');
}

function selectLocType(key) {
    selectedLocType = key;
    document.querySelectorAll('#locOptions .loc-tile').forEach(t => t.classList.toggle('active', t.dataset.key === key));
    document.getElementById('locError').textContent = '';
    const numBox = document.getElementById('locNumberBox');
    const note = document.getElementById('locNote');
    const c = locationConfig[key];
    const phoneBox = document.getElementById('locPhoneBox');
    if (phoneBox) phoneBox.style.display = key === 'self' ? 'block' : 'none';
    if (key === 'self') {
        const pi = document.getElementById('locPhone');
        if (!pi.value) pi.value = fmtPhoneDigits(savedPhoneDigits());
        document.getElementById('locPhoneHint').textContent = "Buyurtmani olishga kelganingizda shu raqamni ayting: buyurtma shu raqam bo'yicha topshiriladi.";
        numBox.style.display = 'none';
        note.textContent = c.noFee !== false ? "Buyurtmani olib ketishni unutmang." : "Buyurtmani o'zingiz olib ketasiz.";
        return;
    }
    note.textContent = '';
    numBox.style.display = 'block';
    document.getElementById('locNumberLabel').textContent = c.label + ' raqami (1–' + c.max + ')';
    const input = document.getElementById('locNumber');
    input.max = c.max;
    input.value = '';
    const nums = document.getElementById('locNumbers');
    numBox.classList.toggle('has-buttons', c.max <= 30);
    nums.innerHTML = c.max <= 30
        ? Array.from({ length: c.max }, (_, i) => '<button type="button" class="loc-num" data-n="' + (i + 1) + '" onclick="pickLocNumber(' + (i + 1) + ')">' + (i + 1) + '</button>').join('')
        : '';
    // Shu turdagi joy avval tanlangan bo'lsa, raqamni oldindan to'ldiramiz
    if (currentLocationKey() === key) pickLocNumber(parseInt(userLocation.address.slice(LOC_PREFIX[key].length), 10));
}

function pickLocNumber(n) {
    if (!n) return;
    document.getElementById('locNumber').value = n;
    syncLocNumber();
}
function syncLocNumber() {
    const v = String(document.getElementById('locNumber').value).trim();
    document.querySelectorAll('#locNumbers .loc-num').forEach(b => b.classList.toggle('active', b.dataset.n === v));
    document.getElementById('locError').textContent = '';
}

function openLocationModal() {
    const modal = document.getElementById('tableSelectModal');
    if (!modal) return;
    renderLocationOptions();
    document.getElementById('locCloseBtn').style.display = userLocation.address ? 'block' : 'none';
    document.getElementById('locNumberBox').style.display = 'none';
    const pb = document.getElementById('locPhoneBox'); if (pb) pb.style.display = 'none';
    document.getElementById('locNote').textContent = '';
    document.getElementById('locError').textContent = '';
    selectedLocType = null;
    const cur = currentLocationKey();
    if (cur && locationConfig[cur].enabled) selectLocType(cur);
    modal.style.display = 'flex';
}

function closeLocationModal() {
    const modal = document.getElementById('tableSelectModal');
    if (modal) modal.style.display = 'none';
}

function changeLocationFromCart() {
    closeCart();
    openLocationModal();
}

function saveInitialLocation() {
    const err = document.getElementById('locError');
    const key = selectedLocType;
    if (!key || !locationConfig[key] || !locationConfig[key].enabled) { err.textContent = 'Iltimos, joylashuvni tanlang.'; return; }
    if (key === 'self') {
        const digits = phoneDigitsOnly();
        if (digits.length !== 9) { err.textContent = "Telefon raqamini to'liq kiriting (9 ta raqam, masalan 90 123 45 67)."; return; }
        userLocation.address = SELF_SERVICE;
        userLocation.phone = '998' + digits;
        try { localStorage.setItem(PHONE_KEY, userLocation.phone); } catch (e) { /* ignore */ }
    } else {
        userLocation.phone = '';
        const c = locationConfig[key];
        const n = String(document.getElementById('locNumber').value).trim();
        if (!/^\d{1,2}$/.test(n) || Number(n) < 1 || Number(n) > c.max) {
            err.textContent = c.label + ' raqamini 1 dan ' + c.max + ' gacha kiriting.';
            return;
        }
        userLocation.address = LOC_PREFIX[key] + n;
    }
    userLocation.deliveryAvailable = false;
    closeLocationModal();
    showNotification('📍 ' + describeLocation() + ' tanlandi!');
    updateLocationChips();
    renderCartItems();
}

// Lokatsiyani saqlash
function saveLocation() {
    localStorage.setItem('userLocation', JSON.stringify(userLocation));
}




// ==================== SAVAT FUNKSIYALARI ====================
// Modaldan savatga qo'shish
function addToCartFromModal() {
    const sel = getModalSelection();
    if (sel.error) { showToast('❌ Xato!', sel.error, '#e74c3c'); return; }
    const img = document.getElementById('modalImg').src;

    // Bir xil mahsulotning turli hajmi/og'irligi alohida qator bo'ladi
    // (ilgari faqat nom bo'yicha birlashtirilib, narx noto'g'ri bo'lib qolardi)
    const key = (sel.itemId || sel.title) + '|' + sel.variant;
    const existing = cart.find(c => (c.key || c.title) === key);
    if (existing) {
        existing.quantity = Math.min(99, existing.quantity + sel.quantity);
    } else {
        cart.push({
            id: Date.now(), key, itemId: sel.itemId, title: sel.title, variant: sel.variant,
            size: sel.size, weight: sel.weight,
            price: fmtNum(sel.unitPrice) + " so'm", priceNum: sel.unitPrice,
            quantity: sel.quantity, image: img
        });
    }
    saveCart();
    updateCartBadge();
    const badge = document.getElementById('cartBadge');
    if (badge) {
        badge.classList.add('bounce');
        setTimeout(() => badge.classList.remove('bounce'), 400);
    }
    showNotification(`${sel.title} savatga qo'shildi!`);
    closeFullscreen();
}

// Mahsulotni savatga qo'shish
function addToCart(item, quantity = 1) {
    const key = (item.id || item.title) + '|';
    const existingItem = cart.find(c => (c.key || c.title) === key);
    if (existingItem) {
        existingItem.quantity = Math.min(99, existingItem.quantity + quantity);
    } else {
        cart.push({
            id: Date.now(), key, itemId: item.id || null, title: item.title, variant: '',
            price: item.price, priceNum: parsePrice(item.price), quantity: quantity, image: item.image
        });
    }
    saveCart();
    updateCartBadge();
    const badge = document.getElementById('cartBadge');
    if (badge) {
        badge.classList.add('bounce');
        setTimeout(() => badge.classList.remove('bounce'), 400);
    }
    showNotification(`${item.title} savatga qo'shildi!`);
}

// Savatni ochish/yopish
function toggleCart() {
    const cartModal = document.getElementById('cartModal');
    if (cartModal.style.display === 'flex') {
        closeCart();
    } else {
        showCart();
    }
}

// Savatni ko'rsatish
function showCart() {
    renderCartItems();
    document.getElementById('cartModal').style.display = 'flex';
}

// Savatni yopish
function closeCart() {
    document.getElementById('cartModal').style.display = 'none';
}

// Narxni parse qilish (son ga aylantirish)
function parsePrice(priceStr) {
    return parseInt(priceStr.replace(/[^0-9]/g, '')) || 0;
}

// Narxni formatlash (so'm uchun)
function formatPrice(price) {
    return fmtNum(price) + " so'm";
}

// Savatdagi mahsulotlarni chiqarish
function renderCartItems() {
    const container = document.getElementById('cartItems');
    const totalContainer = document.getElementById('cartTotalContainer');
    const subtotalElement = document.getElementById('cartSubtotal');
    const deliveryFeeElement = document.getElementById('cartDeliveryFee');
    const totalElement = document.getElementById('cartTotal');
    if (cart.length === 0) {
        container.innerHTML = '<p class="empty-cart">Savat bo\'sh</p>';
        totalContainer.style.display = 'none';
        return;
    }
    let total = 0;
    container.innerHTML = cart.map(item => {
        const itemTotal = item.priceNum * item.quantity;
        total += itemTotal;
        return `<div class="cart-item">
            <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}">
            <div class="cart-item-info">
                <h3>${escapeHtml(item.title)}${item.variant ? ' (' + escapeHtml(item.variant) + ')' : ''}</h3>
                <p>${escapeHtml(item.price)} x ${item.quantity}</p>
                <p class="item-total">Jami: ${formatPrice(itemTotal)}</p>
            </div>
            <div class="cart-quantity-controls">
                <button class="qty-btn-small" onclick="decreaseQuantity(${item.id})">-</button>
                <span class="qty-display">${item.quantity}</span>
                <button class="qty-btn-small" onclick="increaseQuantity(${item.id})">+</button>
            </div>
            <button class="remove-btn" onclick="removeFromCart(${item.id})">✕</button>
        </div>`;
    }).join('');
    // 8% yetkazib berish haqi (500 dan katta qoldiq yuqoriga, kichik pastga)
    const rawDeliveryFee = selfNoFee() ? 0 : total * 0.08;
    const remainder = rawDeliveryFee % 1000;
    const deliveryFee = remainder >= 500 ? Math.ceil(rawDeliveryFee / 1000) * 1000 : Math.floor(rawDeliveryFee / 1000) * 1000;
    const grandTotal = total + deliveryFee;
    totalContainer.style.display = 'block';
    if (subtotalElement) subtotalElement.textContent = formatPrice(total);
    if (deliveryFeeElement) deliveryFeeElement.textContent = selfNoFee() ? "yo'q (o'zi xizmat)" : formatPrice(deliveryFee);
    const feeNote = document.getElementById('cartFeeNote');
    if (feeNote) feeNote.textContent = selfNoFee() ? '' : '(8%)';
    totalElement.textContent = formatPrice(grandTotal);
}

// Mahsulotni savatdan o'chirish
function removeFromCart(id) {
    const removedItem = cart.find(item => item.id === id);
    cart = cart.filter(item => item.id !== id);
    saveCart();
    updateCartBadge();
    renderCartItems();
    if (removedItem) {
        showNotification('🗑 ' + removedItem.title + ' savatdan ochirildi!');
    }
}

// Savatdagi miqdorni oshirish
function increaseQuantity(id) {
    const item = cart.find(i => i.id === id);
    if (item && item.quantity < 99) {
        item.quantity++;
        saveCart();
        updateCartBadge();
        renderCartItems();
    }
}

// Savatdagi miqdorni kamayirish
function decreaseQuantity(id) {
    const item = cart.find(i => i.id === id);
    if (item && item.quantity > 1) {
        item.quantity--;
        saveCart();
        updateCartBadge();
        renderCartItems();
    } else if (item && item.quantity === 1) {
        // Agar 1 bo'lsa, o'chirishni so'rash
        if (confirm("Mahsulotni savatdan o'chirmoqchimisiz?")) {
            removeFromCart(id);
        }
    }
}

// Savatni tozalash
function clearCart() {
    if (confirm('Savatni tozalashni xohlaysizmi?')) {
        cart = [];
        saveCart();
        updateCartBadge();
        renderCartItems();
    }
}

// Savatni localStorage ga saqlash
function saveCart() {
    cartOrderClientId = null; // savat o'zgardi — yangi buyurtma identifikatori kerak
    localStorage.setItem('cart', JSON.stringify(cart));
}

// Savatni localStorage dan olish
function loadCart() {
    const savedCart = localStorage.getItem('cart');
    if (savedCart) {
        cart = JSON.parse(savedCart);
        updateCartBadge();
    }
}

// Kategoriya mosligini tekshirish function
function getCategoryItems(category) {
    // Kategoriya nomini to'g'rilash
    if (category === 'salats') category = 'salads';
    return foodData[category] || foodData.salads || foodData.mains || foodData.drinks || [];
}

// Cart badge yangilash
function updateCartBadge() {
    const badge = document.getElementById('cartBadge');
    const totalItems = cart.reduce((sum, item) => sum + item.quantity, 0);
    badge.textContent = totalItems;
    badge.style.display = totalItems > 0 ? 'flex' : 'none';
    updateCartBar();
}

// Pastki savat paneli: soni va mahsulotlar jami (xizmat haqisiz)
function updateCartBar() {
    const bar = document.getElementById('cartBar');
    if (!bar) return;
    const count = cart.reduce((s, i) => s + i.quantity, 0);
    const sum = cart.reduce((s, i) => s + (i.priceNum || 0) * i.quantity, 0);
    document.getElementById('cartBarCount').textContent = count + ' ta';
    document.getElementById('cartBarTotal').textContent = formatPrice(sum);
    bar.classList.toggle('show', count > 0);
    document.body.classList.toggle('has-cart-bar', count > 0);
}

// Modalda "Tarkibi" bloki: tavsif bo'lmasa sarlavha ham yashiriladi
function setModalDesc(text) {
    const t = (text || '').trim();
    document.getElementById('modalDesc').textContent = t;
    const title = document.getElementById('modalDescTitle');
    if (title) title.style.display = t ? '' : 'none';
}

// Footer: faqat kafe nomi va mualliflik belgisi
function renderFooter() {
    const el = document.getElementById('siteFooter');
    if (!el) return;
    el.innerHTML = '<div class="footer-name"><svg class="cf-mark" aria-hidden="true"><use href="#cf-mark"/></svg>Caffendi</div>' +
        '<div class="footer-copy">© ' + new Date().getFullYear() + ' Caffendi</div>';
}

// Checkout - buyurtma qilish
function checkout() {
    if (cart.length === 0) {
        alert('Savat bo\'sh!');
        return;
    }

    // Agar oldin tanlangan location bo'lsa, shuni ishlat
    if (userLocation.address) {
        // Determine delivery type based on location format
        let deliveryType = 'come';
        let locationInfo = userLocation.address;

        if (userLocation.address.includes('Stol raqami:')) {
            deliveryType = 'table';
        } else if (userLocation.address.includes('Kabina raqami:')) {
            deliveryType = 'kabina';
        } else if (userLocation.address.includes('Tabchan raqami:')) {
            deliveryType = 'tabcha';
        } else if (userLocation.address.includes('Divan raqami:')) {
            deliveryType = 'divan';
        } else if (isSelfService()) {
            deliveryType = 'self';
        } else {
            deliveryType = 'address';
        }

        processOrder(locationInfo, deliveryType);
        return;
    }

    // Agar location tanlanmagan bo'lsa, initial modalni ko'rsatish
    closeCart();
    openLocationModal();
}

// Savatdagi BARCHA mahsulotlar bitta buyurtmada yuboriladi
async function processOrder(locationInfo, deliveryType) {
    if (orderSubmitting) return;
    if (cart.length === 0) {
        showToast('❌ Xato!', "Savat bo'sh!", '#e74c3c');
        return;
    }
    const loc = parseLocationFields(locationInfo);
    if (!cartOrderClientId) cartOrderClientId = newClientOrderId();
    const orderData = {
        clientOrderId: cartOrderClientId,
        items: cart.map(orderItemFromCart),
        ...loc,
        timestamp: new Date().toISOString()
    };
    const count = cart.length;

    orderSubmitting = true; setOrderButtons(true);
    const result = await postOrder(orderData);
    orderSubmitting = false; setOrderButtons(false);

    if (result.ok) {
        closeCart();
        showToast('✅ Muvaffaqiyat!', `Barcha ${count} ta mahsulot bitta buyurtmada yuborildi!${pickupPhoneNote(loc)}`, '#27ae60', '🎉');
        cart = [];
        saveCart();
        updateCartBadge();
        renderCartItems();
    } else if (result.network) {
        saveOrderToQueue(orderData);
        cart = [];
        saveCart();
        updateCartBadge();
        renderCartItems();
        closeCart();
        showToast('📱 Internet yo\'q!', 'Buyurtma saqlandi. Internet tiklanganda yuboriladi.', '#e67e22');
    } else {
        // Savat saqlanadi, qayta bosilsa o'sha clientOrderId ishlatiladi
        showToast('❌ Buyurtma yuborilmadi', result.error, '#e74c3c');
    }
}

// ==================== INITIAL LOCATION SELECTION ====================




// Xabar ko'rsatish
function showNotification(message) {
    const notification = document.createElement('div');
    notification.className = 'notification';
    notification.textContent = message;
    document.body.appendChild(notification);
    setTimeout(() => notification.classList.add('show'), 100);
    setTimeout(() => {
        notification.classList.remove('show');
        setTimeout(() => notification.remove(), 300);
    }, 2000);
}

// Sahifa yuklanganda
document.addEventListener('DOMContentLoaded', () => {
    const loader = document.getElementById('loader');
    setTimeout(() => {
        loader.classList.add('hide');
    }, 2000);
    showMainPage();
    loadCart();
    renderFooter();
    updateCartBar();

    // Joylashuv sozlamalarini (admin paneldan) yuklab, tanlanmagan bo'lsa oynani ochamiz
    loadLocationConfig().then(() => {
        if (!userLocation.address) openLocationModal();
    });

    // Service Worker ro'yhatga olish (PWA uchun)
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/sw.js')
            .then(registration => {
                console.log('Service Worker ro\'yxatga olindi:', registration.scope);
            })
            .catch(error => {
                console.error('Service Worker ro\'yxatga olishda xato:', error);
            });
    }
});

// Miqdor qo'lda yozilganda ham narx yangilansin
(function () {
    const q = document.getElementById('modalQuantity');
    if (q) q.addEventListener('input', updateModalPrice);
})();

// Admin panelda menu o'zgarganda (qo'shish/o'chirish/tahrirlash) sayt qayta yuklanmasdan yangilansin
setInterval(() => { if (!document.hidden && navigator.onLine) loadMenuData(); }, 120000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadMenuData(); });
