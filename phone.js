'use strict';
// O'zbekiston telefon raqamlari bilan ishlash (olib ketish buyurtmalari uchun)

// 998XXXXXXXXX ko'rinishiga keltiradi; noto'g'ri bo'lsa null
function normalizePhone(raw) {
    let d = String(raw === undefined || raw === null ? '' : raw).replace(/\D/g, '');
    if (d.length === 9) d = '998' + d;
    return /^998\d{9}$/.test(d) ? d : null;
}

// 998901234567 -> +998 90 123 45 67
function formatPhone(p) {
    const d = String(p || '');
    if (!/^998\d{9}$/.test(d)) return d;
    return `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10, 12)}`;
}

module.exports = { normalizePhone, formatPhone };
