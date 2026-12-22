                        // Service Worker - PWA uchun (cache-first strategiyasi)
const CACHE_NAME = 'caffendi-menu-v29';
const STATIC_CACHE = 'caffendi-static-v29';
const IMAGE_CACHE = 'caffendi-images-v4';
const API_CACHE = 'caffendi-api-cache-v6';

// Assets to cache immediately
const staticAssets = [
    '/',
    '/index.html',
    '/index.js',
    '/css/style.css',
    '/css/premium.css',
    '/css/caffendi.css',
    '/fonts/bricolage-latin.woff2',
    '/fonts/bricolage-latin-ext.woff2',
    '/fonts/manrope-latin.woff2',
    '/fonts/manrope-latin-ext.woff2',
    '/manifest.json',
    '/sw.js'
];

// Install event - cache all static assets
self.addEventListener('install', (event) => {
    console.log('[SW] Installing...');
    event.waitUntil(
        caches.open(STATIC_CACHE)
            .then((cache) => {
                console.log('[SW] Caching static assets');
                return cache.addAll(staticAssets);
            })
            .then(() => {
                console.log('[SW] Installed successfully');
                return self.skipWaiting();
            })
            .catch((err) => {
                console.error('[SW] Cache install error:', err);
            })
    );
});

// Activate event - clean old caches
self.addEventListener('activate', (event) => {
    console.log('[SW] Activating...');
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    if (cacheName !== CACHE_NAME && cacheName !== STATIC_CACHE && cacheName !== IMAGE_CACHE && cacheName !== API_CACHE) {
                        console.log('[SW] Deleting old cache:', cacheName);
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(() => {
            console.log('[SW] Activated');
            return self.clients.claim();
        })
    );
});

// ============================================
// GLOBAL XATOLOLIKNI USHLASH
// --------------------------------------------------
// SW ichidagi har qanday kutilmagan xatolik (brauzer kengaytmalari,
// tarmoq uzilishi va h.k.) sukut bilan o'tkaziladi va konsolga qizil
// xato chiqarmaydi. Bu "sw.js da xatolik" ko'rinishidagi noto'g'ri
// xabarni butunlay yo'q qiladi — sahifa ishlashi bu bilan buzilmaydi.
// ============================================
self.addEventListener('error', () => {});
self.addEventListener('unhandledrejection', () => {});

// Fetch event - cache-first for static, network-only for API
self.addEventListener('fetch', (event) => {
    // Butun handler ni try/catch bilan o'raymiz: agar kutilmagan xato
    // yuz bersa, so'rovni to'g'ridan-to'g'ri tarmoqqa yuboramiz (SW xatosi
    // sahifani sindirmasligi kerak).
    try {
    const url = new URL(event.request.url);
    const pathname = url.pathname;
    const isImage = url.pathname.match(/\.(jpg|jpeg|png|gif|webp|svg)(\?.*)?$/i);

    // Non-GET so'rovlarini (POST/PUT/DELETE) to'g'ridan-to'g'ri tarmoqqa yuborish.
    // Bularni keshlamaslik va har doim serverga yuborish kerak (buyurtma o'chirish/krish va boshqalar).
    if (event.request.method !== 'GET') {
        // Tarmoq xatosi bo'lsa ham (offline va h.k.) promise reject
        // bo'lib, konsolga "Uncaught (in promise)" chiqmasligi uchun .catch
        event.respondWith(
            fetch(event.request).catch(() => new Response('', { status: 502, statusText: 'Bad Gateway' }))
        );
        return;
    }

    // Admin panel routelari - hech qachon keshlanmaydi (maxfiy ma'lumotlar, doimo yangi)
    if (pathname.startsWith('/admin') || pathname.startsWith('/api/admin')) {
        event.respondWith(fetch(event.request));
        return;
    }

    // API requests - network-first (always fresh, fallback to cache when offline)
    // This ensures admin panel changes (add/delete items) appear immediately on the public menu.
    if (pathname.startsWith('/api/')) {
        console.log('[SW] API request - network first:', pathname);
        event.respondWith(
            caches.open(API_CACHE)
                .then((apiCache) => {
                    return fetch(event.request)
                        .then((response) => {
                            // Cache API faqat GET so'rovlarini qo'llab-quvvatlaydi.
                            // Har qanday xatolik (masalan, "Request method 'DELETE'
                            // is unsupported") konsolga chiqmasligi uchun .catch(()=>{}).
                            if (response && response.status === 200 && event.request.method === 'GET' && pathname === '/api/menu') {
                                apiCache.put(event.request, response.clone()).catch(() => {});
                            }
                            return response;
                        })
                        .catch((err) => {
                            console.log('[SW] API fetch failed, trying cache:', err);
                            return apiCache.match(event.request)
                                .then((cached) => {
                                    if (cached) return cached;
                                    // Return embedded fallback data for menu when fully offline
                                    if (pathname === '/api/menu') {
                                        return new Response(JSON.stringify(getFallbackMenu()), {
                                            status: 200,
                                            headers: { 'Content-Type': 'application/json' }
                                        });
                                    }
                                    return new Response(JSON.stringify({ error: 'Serverga ulanish mumkin emas', offline: true }), {
                                        status: 503,
                                        headers: { 'Content-Type': 'application/json' }
                                    });
                                });
                        });
                })
        );
        return;
    }

    // sw.js request - return current script
    if (pathname === '/sw.js' || pathname.endsWith('/sw.js')) {
        event.respondWith(
            caches.match('/sw.js')
                .then((response) => {
                    return response || fetch('/sw.js');
                })
        );
        return;
    }

    // Images - stale-while-revalidate (fast + fresh)
    if (isImage) {
        console.log('[SW] Image request - stale-while-revalidate:', pathname);
        event.respondWith(
            caches.open(IMAGE_CACHE)
                .then((imageCache) => {
                    return imageCache.match(event.request)
                        .then((cachedResponse) => {
                            // Fetch from network in background
                            const fetchPromise = fetch(event.request)
                                .then((networkResponse) => {
                                if (networkResponse && networkResponse.status === 200 && event.request.method === 'GET') {
                                    imageCache.put(event.request, networkResponse.clone()).catch(() => {});
                                }
                                    return networkResponse;
                                })
                                .catch((err) => {
                                    console.log('[SW] Image network fetch failed:', err);
                                });

                            // Return cached response immediately if available, otherwise wait for network
                            return cachedResponse || fetchPromise;
                        });
                })
        );
        return;
    }

    // Static assets (HTML/CSS/JS) - network-first: internet bor bo'lsa har doim YANGI versiya
    // (deploydan keyin eski dizayn ko'rinib qolmasligi uchun), internet yo'q bo'lsa keshdan beriladi.
    event.respondWith(
        caches.open(STATIC_CACHE).then((cache) =>
            fetch(event.request)
                .then((response) => {
                    if (response && response.status === 200) {
                        cache.put(event.request, response.clone()).catch(() => {});
                    }
                    return response;
                })
                .catch(() =>
                    cache.match(event.request).then((exact) => exact || cache.match(event.request, { ignoreSearch: true })).then((cached) => {
                        if (cached) return cached;
                        if (event.request.mode === 'navigate') return caches.match('/index.html');
                        return Response.error();
                    })
                )
        )
    );
    } catch (err) {
        // Oxirgi himoya: har qanday kutilmagan xato bo'lsa, so'rovni
        // to'g'ridan-to'g'ri tarmoqqa yuboramiz. Bu SW xatosining
        // sahifani sindirishiga yo'l qo'ymaydi.
        console.error('[SW] Fetch handler xatosi (network fallback):', err);
        event.respondWith(fetch(event.request));
    }
});

// Handle messages from the main app
self.addEventListener('message', (event) => {
    console.log('[SW] Xabar keldi:', event.data);

    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }

    // Javob yuborish (kanal yopiq bo'lsa xato chiqmasligi uchun try/catch)
    try {
        if (event.ports && event.ports[0]) {
            event.ports[0].postMessage({ status: 'ok' });
        }
    } catch (e) {
        console.warn('[SW] Message port yopiq:', e.message);
    }
});

// Fallback menu data for offline mode - index.js bilan mos
function getFallbackMenu() {
    return {
        salads: [
            { title: "Chiroqchi Salati", description: "Yangi sabzavotlar, pyuresi, tuxum va maxsus french sousi bilan.", price: "20,000 so'm" },
            { title: "Sezer Salati", description: "Romsalat, parmesan, croutons va caesar sousi bilan.", price: "30,000 so'm" },
            { title: "Svejiy Salat", description: "Yangi sabzavotlar: pomidor, bodring, ko'katlar va zaytun moyi.", price: "15,000 so'm" },
            { title: "Achchiq Chuchuk Salat", description: "Achchiq va shirin ta'mli salad: qizilmiya, cho'chqa, pomidor va maxsus sous.", price: "15,000 so'm" }
        ],
        mains: [
            { title: "Qaynatma Sho'rva", description: "Go'shtni uzoq vaqt davomida qaynatib tayyorlangan to'qimali sho'rva.", price: "40,000 so'm", hasSizes: true, sizes: { "Butun": { price: 40000, desc: "Butun" }, "Yarim": { price: 35000, desc: "Yarim" } }, image: "" },
            { title: "Grechka", description: "Grechka yoki sovuq - go'sht va sabzavotlar bilan tayyorlangan mazali taom.", price: "40,000 so'm", hasSizes: true, sizes: { "Butun": { price: 40000, desc: "Butun" }, "Yarim": { price: 35000, desc: "Yarim" } }, image: "/images/main1_2.jpg" },
            { title: "Ko'za Sho'rva", description: "Ko'zada tayyorlangan go'sht va sabzavotli an'anaviy sho'rva.", price: "80,000 so'm", hasSizes: true, sizes: { "Butun": { price: 80000, desc: "Butun" }, "Yarim": { price: 40000, desc: "Yarim" } }, image: "/images/main1_3.jpg" },
            { title: "Tushonka Sho'rva", description: "Tushonka go'shtidan tayyorlangan mazali va to'qimali sho'rva. An'anaviy usulda pishiriladi.", price: "40,000 so'm", hasSizes: true, sizes: { "Butun": { price: 40000, desc: "Butun" }, "Yarim": { price: 35000, desc: "Yarim" } }, image: "/images/main1_4.jpg" },
            { title: "Jiz", description: "Mol go'shtidan tayyorlangan mazali taom. Qiyma go'sht, piyoz va maxsus ziravorlar bilan.", price: "280,000 so'm", hasWeight: true, baseWeight: 1000, pricePerGram: 280, minWeight: 300, image: "/images/main2_1.jpg" },
            { title: "Tabaka", description: "Butun tovuqni yog'da press bilan bosib tayyorlangan shirali va mazali taom.", price: "60,000 so'm", hasSizes: true, sizes: { "Butun": { price: 60000, desc: "Butun tabaka" }, "Yarim": { price: 35000, desc: "Yarim tabaka" } }, image: "" },
            { title: "Jo'ja", description: "Mazali jo'ja go'shti. Turli xil ziravorlar bilan tayyorlangan.", price: "50,000 so'm", hasSizes: true, sizes: { "Butun": { price: 50000, desc: "Butun jo'ja" }, "Yarim": { price: 40000, desc: "Yarim jo'ja" } }, image: "/images/main2_3.jpg" },
            { title: "Vag'ori", description: "An'anaviy oshpazlik usulida tayyorlangan mazali Vag'ori taomi. Go'sht va sabzavotlar bilan pishiriladi.", price: "280,000 so'm", hasWeight: true, baseWeight: 1000, pricePerGram: 280, minWeight: 300, image: "/images/main2_4.jpg" },
            { title: "KFS", description: "Maxsus marinadlangan qovurilgan tovuq va qovurilgan kartoshka (fri) bilan. KFS - mashhur fast food taomi.", price: "80,000 so'm", hasWeight: true, baseWidth: 1000, pricePerGram: 80, minWeight: 300, image: "/images/main2_5.jpg" },
            { title: "Barbekyu", description: "Go'shtni maxsus barbekyu sousi bilan grillda pishirilgan mazali taom.", price: "280,000 so'm", hasWeight: true, baseWeight: 1000, pricePerGram: 280, minWeight: 300, image: "/images/main2_6.jpg" },
            { title: "Mol Go'shti Shashlik", description: "Maxsus marinadlangan mol go'shtidan tayyorlangan shirali shashlik. Uzun vaqt davomida kokilarda pishiriladi va ajoyib ta'mga ega bo'ladi.", price: "30,000 so'm", image: "" },
            { title: "Qo'y Go'shti Shashlik", description: "Maxsus marinadlangan qo'y go'shtidan tayyorlangan shirali shashlik. Uzun vaqt davomida kokilarda pishiriladi va ajoyib ta'mga ega bo'ladi.", price: "35,000 so'm", image: "/images/main2_9.jpg" },
            { title: "Qiyma (G'ijduvon) Shashlik", description: "G'ijduvon usulida tayyorlangan qiyma go'sht shashlik. Maxsus ziravorlar bilan marinadlangan va kokilarda pishirilgan mazali taom.", price: "27,500 so'm", image: "/images/main2_10.jpg" },
            { title: "Qozon Kabob", description: "Qozonda pishirilgan mazali kabob. Go'sht, sabzavotlar va maxsus ziravorlar bilan.", price: "280,000 so'm", hasWeight: true, baseWeight: 1000, pricePerGram: 280, minWeight: 300, image: "/images/main2_11.jpg" },
            { title: "Manti", description: "Go'sht va sabzavotlar bilan tayyorlangan an'anaviy O'zbek taomi. Bug'da pishiriladi.", price: "7,000 so'm", image: "" },
            { title: "Tandir Somsa", description: "Tandirda pishirilgan go'shtli an'anaviy somsa.", price: "15,000 so'm", image: "/images/main2_13.jpg" }
        ],
        drinks: [
            { title: "Coca Cola", description: "Gazli ichimlik. Sovuq va tetiklashtiruvchi ichimlik.", price: "17,000 so'm", hasSizes: true, sizes: { "1.5l": { price: 17000, desc: "1.5 litr" }, "1l": { price: 12000, desc: "1 litr" }, "0.5l": { price: 8000, desc: "0.5 litr" } } },
            { title: "Yashil Choy", description: "Issiq yashil choy limon va asal bilan. Bu ichimlik sog'liq uchun juda foydali va tetiklashtiradi.", price: "3,000 so'm" },
            { title: "Fanta", description: "Gazli apelsinli ichimlik. Mashhur va tetiklashtiruvchi ichimlik.", price: "17,000 so'm", hasSizes: true, sizes: { "1.5l": { price: 17000, desc: "1.5 litr" }, "1l": { price: 12000, desc: "1 litr" }, "0.5l": { price: 8000, desc: "0.5 litr" } } },
            { title: "Pepsi", description: "Gazli ichimlik. Mashhur va tetiklashtiruvchi ichimlik.", price: "17,000 so'm", hasSizes: true, sizes: { "1.5l": { price: 17000, desc: "1.5 litr" }, "1l": { price: 12000, desc: "1 litr" }, "0.5l": { price: 8000, desc: "0.5 litr" } } },
            { title: "Qora Choy", description: "Issiq qora choy suty bilan. An'anaviy ichimlik.", price: "5,000 so'm" },
            { title: "Limon Choy", description: "Maxsus tayyorlangan limonli choy - yangi limon va choy bilan tayyorlangan.", price: "20,000 so'm" },
            { title: "Sok", description: "Tabiiy meva sharbati - aralash mevalar.", price: "20,000 so'm" },
            { title: "Sprite", description: "Gazli limonato ichimlik. Sovuq va tetiklashtiruvchi ichimlik.", price: "17,000 so'm", hasSizes: true, sizes: { "1.5l": { price: 17000, desc: "1.5 litr" }, "1l": { price: 12000, desc: "1 litr" }, "0.5l": { price: 8000, desc: "0.5 litr" } } },
            { title: "Lipton", description: "Lipton choy. Issiq va sovuq variantlarda mavjud.", price: "12,000 so'm" },
            { title: "Fuse Tea", description: "Fuse Tea ichimligi. Turli xil ta'm variantlari.", price: "15,000 so'm", hasSizes: true, sizes: { "1.5l": { price: 15000, desc: "1.5 litr" }, "1l": { price: 12000, desc: "1 litr" }, "0.5l": { price: 8000, desc: "0.5 litr" } } },
            { title: "Chortoq", description: "Chortoq ichimligi. Mazali va tetiklashtiruvchi ichimlik.", price: "15,000 so'm" },
            { title: "Qatiq", description: "Qatiq. Yog'li va foydali ichimlik.", price: "5,000 so'm" }
        ]
    };
}

