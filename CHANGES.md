# O'zgarishlar

## Caffendi brend dizayni
- Yangi `public/css/caffendi.css`: ranglar, shriftlar (Bricolage Grotesque + Manrope, loyiha ichida) va barcha asosiy ko'rinishlar.
- Ranglarni almashtirish: `index.html` dagi `<html data-brand="mocha">` ni `berry` yoki `matcha` ga o'zgartiring.
- Yangi logotip belgisi (finjon), yuklanish ekrani, hero, kategoriya va taom kartalari, savat va footer yangilandi.
- Tashqi shrift va Unsplash so'rovlari olib tashlandi (tezroq yuklanadi).

## Telegram olib tashlandi
- Buyurtmalar faqat admin panelga tushadi; bot, webhook, SMS va Telegram diagnostikasi o'chirildi.
- Saytdagi "Bog'lanish" bloki (telefon, Instagram, Telegram havolalari) olib tashlandi.
- Admin: Buyurtmalar sahifasi avtomatik yangilanadi, yangi buyurtmada xabar beradi.

---
(Quyida eski o'zgarishlar tarixi.)

# O'zgarishlar (tuzatishlar)

## Telegramga buyurtma
- Buyurtma avval Telegramga yuboriladi, keyin saqlanadi (saqlash xatosi endi buyurtmani to'xtatmaydi).
- Markdown -> HTML rejimi: nomda `_ * [` bo'lsa ham xabar rad etilmaydi; baribir xato bo'lsa oddiy matn bilan qayta yuboriladi.
- ECONNRESET/timeout bo'lsa 1 marta qayta uriniladi. `CHAT_ID` da bir nechta chat (vergul bilan) mumkin.
- `clientOrderId`: qayta bosish / tarmoq uzilishida buyurtma ikki marta ketmaydi.
- Narx serverda menudan hisoblanadi (mijoz narxni o'zgartira olmaydi). Hajm (Butun/Yarim, 0.5l...) va og'irlik (gramm) xabarda ko'rinadi.
- Xizmat haqi (8%) saytdagi bilan bir xil yaxlitlanadi; vaqt Toshkent vaqtida.
- `POST /api/admin/telegram-test` — botga test xabar yuboradi.

## Narx/savat xatolari
- Miqdor 2 marta ko'paytirilardi (jami narx yuborilib, server yana ko'paytirardi) — tuzatildi.
- Og'irlik bilan olinadigan taomda (Jiz, Vag'ori...) tanlangan gramm hisobga olinmasdi — tuzatildi.
- Savatda bir mahsulotning turli hajmi birlashib, narxi buzilardi — endi alohida qator.
- Offline navbat cheksiz aylanib, bir buyurtmani qayta-qayta yuborishi mumkin edi — tuzatildi.
- `available:false` mahsulotlar saytda ko'rinmaydi va buyurtma qilib bo'lmaydi.
- O'chirilgan kategoriyaning eski mahsulotlari qayta paydo bo'lmaydi.

## Menu ma'lumotlari / bot
- "Chiroqchi Salati": `20,000 som` -> `20,000 so'm`.
- Bot buyruqlari (/mains, /deserts) bo'sh chiqardi — endi kategoriyalar menudan dinamik olinadi.

## Xavfsizlik
- Admin paroli va sessiya kaliti kodda yozilgan edi — endi faqat `.env` (`ADMIN_PASSWORD`).
- `express.static(__dirname)`: server.js, data/orders.json, loglar hamma uchun ochiq edi — endi faqat `public/`.
- `/api/debug` admin uchun; login va buyurtmaga limit; tokenni xavfsiz solishtirish.
- vercel.json: `includeFiles`, `/admin` -> server.js.

## package.json
- `@vercel/kv` (deprecated) -> `@upstash/redis` (storage.js moslashtirildi, env nomlari o'sha: KV_REST_API_URL/TOKEN).
- `engines` >=18, `build` skripti Windows'da ham ishlaydi, package-lock qayta yaratildi.

## Suratlar
- Foto yuklanmasa yoki bo'sh bo'lsa, taomga mos belgi (🥟 🍢 🍵 🥗 ...) chiqadi.

## Suratlar papkasi: public/images/
- Har bir taom uchun `public/images/<id>.svg` (38 ta) va kategoriyalar uchun `cat-salads/mains1/mains2/drinks.svg`.
- `data/menu.json` da `image` = `/images/<id>.svg`; eski havola `imageSource` maydonida saqlandi.
- Bosh sahifadagi kategoriya kartalari ham shu fayllarga ulandi.
- Admin panelda rasm maydoni endi `/images/...` yo'lini ham qabul qiladi.
- Haqiqiy foto qo'yish: faylni `public/images/` ga tashlang va admin panelda yo'lini yozing (masalan `/images/manti.jpg`).

## Haqiqiy fotolarni yuklash
- `npm run images` — `imageSource` havolalaridagi rasmlarni `public/images/` ga yuklab, `menu.json` ni yangilaydi.
- Yuklanmaganlari uchun SVG rasm qoladi; qayta ishga tushirsa, yuklanganlarini o'tkazib yuboradi.

## Umumiy tozalash va yaxshilashlar (oxirgi tur)
- Admin panel: yangi buyurtma formati (jami, xizmat haqi, bir nechta mahsulot) to'g'ri ko'rsatiladi; matnlar xavfsiz (XSS yo'q); "mavjud" hisoblagich tuzatildi; konsolga token yozilishi olib tashlandi.
- Botga yuborilmagan buyurtma admin panelda belgilanadi, 🔁 tugmasi bilan qayta yuboriladi (`POST /api/admin/orders/:id/resend`).
- Zaxira (offline) menu, service worker va boshlang'ich HTML kartalardagi tashqi rasm havolalari mahalliy `/images/...` ga almashtirildi — sayt endi tashqi saytlarga bog'liq emas.
- Ishlatilmaydigan 29 ta SVG, ildizdagi eskirgan nusxalar (index.js, admin.js, css va h.k.), loglar va vaqtinchalik fayllar o'chirildi. Faqat `public/` ishlatiladi.
- `npm run webhook -- https://sayt` — bot buyruqlari uchun webhook o'rnatadi.
- README yangilandi (eski "server.js ga token yozing" ko'rsatmasi noto'g'ri edi).

## Admin paroli va menu sinxronligi
- Parol endi `data/settings.json` / KV da scrypt xeshi sifatida saqlanadi; panelda o'zgartirish, 👁️ ko'rsatish tugmasi va "saqlangan parolni o'chirish" (.env ga qaytish) qo'shildi.
- Parol o'zgarsa, eski sessiyalar bekor bo'ladi; urinishlar cheklangan.
- Saytdagi kategoriyalar va sahifalar endi to'liq dinamik (admin qo'shgan/o'chirgan kategoriya saytda ham paydo bo'ladi/yo'qoladi); sayt 60 soniyada va sahifaga qaytganda menuni yangilaydi.
- O'chirilgan/"mavjud emas" taom savatdan olib tashlanadi, serverda buyurtma rad etiladi.
- Mahsulotni boshqa kategoriyaga ko'chirish; kategoriya ID si tekshiriladi.
- Server ishga tushayotganda kelgan so'rov bo'sh menu ko'rmaydi (initPromise).

## Yangi suratlar (public/images/)
- halisa.jpg, meva.jpg, non_katta.jpg, non_kichik.jpg, qanot_shashlik.jpg, set.jpg — saytdagi kartochka nisbatiga (1.6:1) kesilgan, kamera yozuvi ("nubia A57 / sana") olib tashlangan, hajmi 100-130 KB gacha kichraytirilgan, EXIF o'chirilgan.
- Admin panelda mahsulotga rasm berish: rasm maydoniga `/images/meva.jpg` kabi yo'l yoziladi (fayl nomi kichik harflarda!).

## Divan (1-4)
- Joylashuv tanlashga "Divan (1-4)" qo'shildi: 1, 2, 3 va 4 qabul qilinadi (chegara raqamlari ham); 0, 5, kasr va harflar rad etiladi (saytda ham, serverda ham).
- Telegram xabarida "🛋️ Divan raqami: N", admin panelda "Divan: N" ko'rinadi.

## Umumiy tekshiruv va tuzatishlar (so'nggi tur)
- **Narx xatosi:** og'irlik bilan sotiladigan taomlarda (Jiz, Vag'ori, Barbekyu, Qozon Kabob) ko'rsatilgan narx 280,000 edi, hisob esa 260 so'm/gramm bo'yicha ketardi. Endi gramm narxi har doim narx matnidan hisoblanadi (yuklanganda, yaratganda va tahrirlaganda), `menu.json` tuzatildi, offlayn zaxira menu ham yangilandi.
- **Sok Viko:** "hajmli" deb belgilangan, lekin hajmlari bo'sh edi — tuzatildi; tashqi (Google) rasm havolasi o'rniga `/images/sok_viko.jpg` ulandi.
- **Admin forma:** hajm variantlari (`nomi | narxi`) va minimal og'irlik maydonlari qo'shildi (avval belgi qo'yib bo'lardi-yu, hajmlarni kiritib bo'lmasdi). Hajm va og'irlik bir vaqtda tanlanmaydi.
- **Admin forma:** tahrirlashda kategoriya o'zgartirilsa, mahsulot haqiqatan ko'chadi (avval jimgina e'tiborsiz qoldirilardi).
- **Admin forma:** har saqlashda asosiy sahifaga uloqtirib yuborish olib tashlandi — ketma-ket bir nechta mahsulot qo'shsa bo'ladi.
- **Service worker:** admin ma'lumotlari (buyurtmalar) brauzer keshiga yozilmaydi, faqat `/api/menu` keshlanadi.
- **Rasmlar:** 10 ta katta rasm siqildi (2.6 MB → 1 MB, nomlari va formati o'sha-o'sha, ko'rinishi o'zgarmadi).
- **Kod:** `closeLocationModal` takroriy funksiyasi olib tashlandi; `server.js` ichiga IPv4-birinchi DNS sozlamasi kiritildi (Telegram'ga ulanish muammosi uchun; start buyrug'iga bog'liq emas).

## KV xatosi va ma'lumotlar xavfsizligi
- **Buyurtmani o'chirishda "KV xatosi":** xato endi sababi bilan tushunarli xabar beradi (limit tugagan / token noto'g'ri / read-only token / aloqa yo'q). Admin panelda Sozlamalar → "KV ni tekshirish" tugmasi qo'shildi (`GET /api/admin/kv-status`).
- Saqlash yiqilganda xotiradagi ro'yxat buzilmaydi: buyurtma o'chirilmay qoladi, holat o'zgartirish bekor qilinadi (avval xotira va baza farq qilib qolardi).
- KV'dan o'qish xatosida endi eski fayl ma'lumoti xotiraga yozilmaydi (admin o'zgartirgan menu/parol yo'qolishi mumkin edi).
- Upstash limitini tejash: har so'rov faqat kerakli kalitni o'qiydi + qisqa muddat xotirada saqlanadi (30 ta menu so'rovi avval 90 ta KV chaqiruvi edi, endi 0-2). Sayt menuni 2 daqiqada yangilaydi (avval 1 daqiqa).
- Buyurtmalar ro'yxati ~700 KB dan oshsa, eng eski bajarilgan/bekor qilinganlari tashlanadi (Upstash so'rov hajmi chegarasi).

## Yangi taomlar va "Qo'shimcha" kategoriyasi
- **Suyuq ovqatlar:** Halisa — 30,000 so'm (`/images/halisa.jpg`).
- **Asosiy taomlar:** Avashnoy Jiz — 280,000 so'm / 1 kg (Jiz kabi og'irlik bo'yicha, min. 300 g), Jiz'dan keyin turadi.
- **Yangi kategoriya "🍞 Qo'shimcha":** Katta non (6,000), Kichik non (5,000), Set (99,000) va Meva (narxi yo'q — hozircha "mavjud emas", admin panelda narx yozib yoqiladi).
- Suratlar (`halisa`, `meva`, `non_katta`, `non_kichik`, `set`) oldingi yuklangan nusxalar bilan bir xil ekan; allaqachon kesilgan, siqilgan va kamera yozuvi olib tashlangan holda `public/images/` da turibdi. Kategoriya rasmi: `cat-extras.svg`.
- Kategoriya rasmlari (`cat-*.svg`) dagi yozuv rangi xatosi tuzatildi.
- **Vercel (KV):** jonli menu KV'da turgani uchun, menu.json'ga qo'shilgan yangi mahsulotlar endi `seedVersion` / `since` mexanizmi bilan KV'dagi menuga **bir marta** avtomatik qo'shiladi (mavjudlari o'zgarmaydi, admin o'chirgan eski mahsulotlar qaytmaydi, takrorlanmaydi).

## Meva, Set, Qanotcha va suratlarni to'g'rilash
- **Meva** — 50,000 so'm, endi saytda ko'rinadi (Qo'shimcha kategoriyasida).
- **Set** — tavsifi: "1 ta kichik non, 1 L Coca-Cola va 3 ta halisa." (narxi 99,000 so'm).
- **Qanotcha** — Asosiy taomlarga qo'shildi, 15,000 so'm, shashliklar yonida (`qanot_shashlik.jpg`).
- Jonli (KV) menudagi mavjud Meva va Set ham yangilanishi uchun `seedPatches` mexanizmi qo'shildi (bir marta, faqat ko'rsatilgan maydonlar; admin o'zgartirgan narx va o'chirgan taomlarga tegilmaydi). `seedVersion` = 3.
- **Barcha suratlar** saytdagi karta formatiga (1.6:1) keltirildi: keng suratlar markazdan kesildi, tik/kvadrat mahsulot suratlari (shisha, banka, tik fotolar) kesilmasdan to'liq ko'rinadigan qilib xira fon ustiga joylandi. Nomlari va formatlari o'zgarmadi.
- "Sprite" suratidagi stock-sayt yozuvi (shutterstock) kesib tashlandi; "Svejiy Salat" suratidagi ortiqcha oq maydon olib tashlandi.

## Telegram diagnostikasi va Node versiyasi
- **Node versiyasi:** `package.json` da `engines.node` `>=18.0.0` edi, shuning uchun Vercel eng yangi Node 26.x ni tanlardi (dashboarddagi 24.x ustidan "override"). Endi `24.x` (LTS) ga mahkamlandi; kod Node 22, 24 va 26 da sinovdan o'tdi.
- **Admin panel → Sozlamalar → 🤖 Telegram bot:** "Ulanishni tekshirish" (server tomonidan: token formati, bot nomi, har bir chat) va "Test xabar yuborish" tugmalari. Xatolik sababi tushunarli yoziladi (token xato / CHAT_ID xato / botga /start yozilmagan / tarmoq).
- Botga yuborilmagan buyurtmada "⚠️" belgisiga sichqoncha olib borilsa, sababi ko'rinadi; buyurtmaga sabab ham saqlanadi.
- Yuborish: bir nechta chatga parallel; Vercel'da umumiy ~9 soniya muddatga sig'adigan urinishlar (6 s timeout); `TELEGRAM_TIMEOUT_MS` env bilan o'zgartirish mumkin.
- `BOT_TOKEN` / `CHAT_ID` Vercel'da qo'shtirnoq, bo'sh joy yoki yangi qator bilan kiritilgan bo'lsa ham to'g'ri o'qiladi; `CHAT_ID` da bir nechta chat (vergul/bo'sh joy bilan) mumkin.

## Buyurtma KV ga bog'liq bo'lmay qoldi (saytdan buyurtma "botga yuborilmadi" xatosi)
- **Sabab:** buyurtma yo'lida Telegramdan oldin KV'dan o'qish, keyin KV'ga yozishni kutish bor edi. KV sekin/ulanmagan bo'lsa (Upstash klienti standart holatda 5 marta qayta uriniladi), so'rov Vercel'ning ~10 soniya chegarasiga urilib, xato bilan tugardi — Telegram esa o'sha paytda yaxshi ishlayotgan bo'lardi.
- Har bir KV chaqiruvi 4 soniya bilan cheklandi, qayta urinishlar kamaytirildi.
- Buyurtma yo'lida KV o'qish 2 soniyadan oshmaydi; KV javob bermasa, 15 soniya davomida unga umuman murojaat qilinmaydi (xotiradagi menu bilan ishlanadi) — keyingi buyurtmalar kechikmaydi.
- Telegram'ga yuborishga qolgan vaqt hisoblanadi (so'rov boshidan ~9.3 s ichida), KV'ga yozish 2.5 soniya bilan cheklangan va javobni kutdirmaydi.
- Xato bo'lsa, saytdagi xabarda qisqa kod ko'rinadi: `[TG_401]` (token xato), `[TG_400]` (chat topilmadi), `[TG_NET]` (tarmoq), `[SRV]` (server xatosi).

## Baliq, Limon, Xalodni, Gazsiz suv (katta)
- **Asosiy taomlar:** Sazan Baliq (hajm: Katta 180,000 / Kichik 160,000 so'm, `baliq_sazan.jpg`) va Sudak File (150,000 so'm, `baliq_sudak.jpg`) — Qanotchadan keyin.
- **Qo'shimcha:** Limon — 10,000 so'm, Xalodni — 30,000 so'm (rasmsiz — taom belgisi chiqadi).
- **Ichimliklar:** Gazsiz Suv (katta) — 65,000 so'm (mavjud "Gazsiz Suv" 5,000 so'm dan ajratish uchun; rasmi o'sha suvniki).
- `seedVersion` = 4: bu mahsulotlar Vercel'dagi jonli (KV) menuga ham bir marta o'z-o'zidan qo'shiladi.

## Admin o'zgarishlari yo'qolib qolmasligi (doimiy saqlash)
- **Xato (ma'lumot yo'qolishi):** server sovuq ishga tushganda KV vaqtincha javob bermasa, fayldagi eski menu xotiraga olinib, KV'ga YOZIB yuborilardi va admin o'zgarishlari eski ma'lumot bilan almashib ketardi. Endi KV'dan o'qib bo'lmasa, vaqtincha fayldagi nusxa ko'rsatiladi, lekin KV'ga hech narsa yozilmaydi.
- **Jimgina saqlamaslik:** Vercel'da KV ulanmagan bo'lsa, o'zgarishlar "saqlandi" deb ko'rinib, server qayta ishga tushganda yo'qolardi. Endi aniq xato chiqadi ("KV ulanmagan"), saqlab bo'lmaydi.
- **Eski nusxa ustiga yozmaslik:** admin o'zgartirganda KV'dan yangi ma'lumot o'qilmagan bo'lsa (aloqa yo'q), so'rov rad etiladi (503) — boshqa instance yozgan ma'lumotni o'chirib yubormaslik uchun.
- **Admin panelda qizil banner:** KV ulanmagan yoki ishlamayotgan bo'lsa, panel ochilganda yuqorida ogohlantirish chiqadi.
