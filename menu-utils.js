// Kategoriya ID larini kategoriya nomidan hosil qilish (faqat lotin harflari, raqam va _)
const CYR = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l',
    м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh',
    щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h'
};

function slugifyCategoryName(name) {
    let s = String(name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    s = s.replace(/[ʻʼ`´'’‘]/g, '');                       // o'z -> oz, qo'shimcha -> qoshimcha
    s = s.replace(/[а-яёўқғҳ]/g, ch => CYR[ch] !== undefined ? CYR[ch] : '');
    return s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40).replace(/_+$/g, '');
}

// Har bir kategoriya ID sini uning nomiga moslaydi (mahsulotlar bilan birga ko'chiriladi, tartib saqlanadi).
// ID band bo'lsa yoki nomdan ID chiqmasa, eski ID qoladi. O'zgarish bo'lsa true qaytaradi.
function syncCategoryIds(menu) {
    if (!menu || !menu.categories) return false;
    const cats = menu.categories, items = menu.items || {};
    const newCats = {}, newItems = {};
    const claimed = new Set();
    let changed = false;
    const entries = Object.entries(cats);
    const currentIds = new Set(entries.map(([cid]) => cid));
    for (const [cid, cat] of entries) {
        let target = slugifyCategoryName(cat && cat.name) || cid;
        if (target !== cid && (claimed.has(target) || (currentIds.has(target)))) target = cid;
        if (claimed.has(target)) target = cid;
        claimed.add(target);
        if (target !== cid) changed = true;
        newCats[target] = cat;
        newItems[target] = Array.isArray(items[cid]) ? items[cid] : [];
    }
    for (const [cid, list] of Object.entries(items)) {
        if (!(cid in newItems) && !claimed.has(cid) && !currentIds.has(cid)) newItems[cid] = list;
    }
    if (changed) { menu.categories = newCats; menu.items = newItems; }
    return changed;
}

module.exports = { slugifyCategoryName, syncCategoryIds };
