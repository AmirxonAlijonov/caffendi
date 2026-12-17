// ============================================
// STATISTIKA (admin panel)
// Buyurtmalar brauzerda hisoblanadi: server va ma'lumotlar bazasiga yangi yuk tushmaydi.
// Vaqt Toshkent bo'yicha (UTC+5) hisoblanadi, bekor qilingan buyurtmalar hisobga olinmaydi.
// ============================================
(function () {
    const TZ_MS = 5 * 3600 * 1000;
    const DAY_MS = 86400000;
    const WEEKDAYS = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
    const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
    const STATUS_LABELS = { pending: 'Yangi', processing: 'Tayyorlanmoqda', completed: 'Bajarilgan', cancelled: 'Bekor qilingan' };
    const DEFAULT_LABELS = { stol: 'Stol', kabina: 'Kabina', tabcha: 'Tabchan (karavot)', divan: 'Divan', self: "O'zi xizmat (olib ketish)" };

    let statsRange = '30';
    let statsMetric = 'orders';
    let statsData = null; // { orders, menu, labels }

    // ---------- yordamchilar ----------
    const shifted = ts => new Date(new Date(ts).getTime() + TZ_MS);
    const dayKeyOf = ts => shifted(ts).toISOString().slice(0, 10);
    const addDays = (key, n) => new Date(Date.parse(key + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
    const todayKey = () => new Date(Date.now() + TZ_MS).toISOString().slice(0, 10);
    const orderTs = o => o.createdAt || o.timestamp;
    const fmt = n => Number(n || 0).toLocaleString('en-US');
    const shortMoney = n => {
        n = Number(n || 0);
        if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + ' mln';
        if (n >= 1e3) return Math.round(n / 1e3) + ' ming';
        return String(n);
    };
    const hourLabel = h => String(h).padStart(2, '0') + ':00';
    const ddmm = key => key.slice(8, 10) + '.' + key.slice(5, 7);

    function lineTotal(it) {
        const qty = Number(it.quantity) || 1;
        return Number(it.lineTotal) || (Number(it.unitPrice) || 0) * qty ||
            (parseInt(String(it.price || '').replace(/\D/g, ''), 10) || 0) * qty;
    }
    function orderTotal(o) {
        return Number(o.finalTotal) || (o.items || []).reduce((s, it) => s + lineTotal(it), 0);
    }

    // Buyurtma joyi: tur + aniq joy (masalan, "Stol 4")
    function placeOf(o, labels) {
        const L = k => labels[k] || DEFAULT_LABELS[k];
        if (o.divanNumber) return { type: 'divan', typeLabel: L('divan'), place: `${L('divan')} ${o.divanNumber}` };
        if (o.tabchaNumber) return { type: 'tabcha', typeLabel: L('tabcha'), place: `${L('tabcha')} ${o.tabchaNumber}` };
        if (o.kabinaNumber) return { type: 'kabina', typeLabel: L('kabina'), place: `${L('kabina')} ${o.kabinaNumber}` };
        if (o.tableNumber) return { type: 'stol', typeLabel: L('stol'), place: `${L('stol')} ${o.tableNumber}` };
        if (o.selfService) return { type: 'self', typeLabel: L('self'), place: L('self') };
        return { type: 'other', typeLabel: 'Boshqa', place: 'Boshqa' };
    }

    // ---------- davr bo'yicha saralash ----------
    function rangeBounds(range) {
        const t = todayKey();
        if (range === 'today') return { from: t, to: t, prevFrom: addDays(t, -1), prevTo: addDays(t, -1), label: 'kechagiga' };
        if (range === '7') return { from: addDays(t, -6), to: t, prevFrom: addDays(t, -13), prevTo: addDays(t, -7), label: 'oldingi 7 kunga' };
        if (range === '30') return { from: addDays(t, -29), to: t, prevFrom: addDays(t, -59), prevTo: addDays(t, -30), label: 'oldingi 30 kunga' };
        return { from: '0000-00-00', to: '9999-99-99', prevFrom: null, prevTo: null, label: '' };
    }
    const inRange = (o, from, to) => {
        const ts = orderTs(o);
        if (!ts) return false;
        const k = dayKeyOf(ts);
        return k >= from && k <= to;
    };

    // ---------- hisoblash ----------
    function aggregate(orders, ctx) {
        const r = {
            count: 0, revenue: 0, fee: 0, portions: 0,
            items: new Map(), soldById: new Map(), cats: new Map(), places: new Map(), types: new Map(),
            hours: Array(24).fill(0), weekdays: Array(7).fill(0)
        };
        for (const o of orders) {
            r.count++;
            const total = orderTotal(o);
            r.revenue += total;
            r.fee += Number(o.serviceFee) || 0;

            const ts = shifted(orderTs(o));
            r.hours[ts.getUTCHours()]++;
            r.weekdays[ts.getUTCDay()]++;

            const p = placeOf(o, ctx.labels);
            const pl = r.places.get(p.place) || { name: p.place, orders: 0, revenue: 0 };
            pl.orders++; pl.revenue += total; r.places.set(p.place, pl);
            const ty = r.types.get(p.type) || { name: p.typeLabel, orders: 0, revenue: 0 };
            ty.orders++; ty.revenue += total; r.types.set(p.type, ty);

            const seenItems = new Set();
            for (const it of o.items || []) {
                const qty = Number(it.quantity) || 1;
                const sum = lineTotal(it);
                r.portions += qty;

                const name = it.product || it.itemId || 'Noma\'lum';
                const row = r.items.get(name) || { name, qty: 0, revenue: 0, orders: 0 };
                row.qty += qty; row.revenue += sum;
                if (!seenItems.has(name)) { row.orders++; seenItems.add(name); }
                r.items.set(name, row);

                if (it.itemId) r.soldById.set(it.itemId, (r.soldById.get(it.itemId) || 0) + qty);

                const catId = ctx.catOfItem.get(it.itemId);
                const catName = catId ? (ctx.catNames[catId] || catId) : 'Boshqa';
                const c = r.cats.get(catName) || { name: catName, qty: 0, revenue: 0 };
                c.qty += qty; c.revenue += sum; r.cats.set(catName, c);
            }
        }
        return r;
    }

    // Davr bo'yicha grafik (soat / kun / oy)
    function buildSeries(orders, range) {
        const buckets = [];
        const add = (key, label) => buckets.push({ key, label, orders: 0, revenue: 0 });
        let keyOf;
        if (range === 'today') {
            for (let h = 0; h < 24; h++) add(h, hourLabel(h));
            keyOf = o => shifted(orderTs(o)).getUTCHours();
        } else {
            let from, to = todayKey(), monthly = false;
            if (range === '7') from = addDays(to, -6);
            else if (range === '30') from = addDays(to, -29);
            else {
                const keys = orders.map(o => dayKeyOf(orderTs(o))).sort();
                from = keys[0] || to;
                const span = (Date.parse(to) - Date.parse(from)) / DAY_MS;
                if (span > 62) monthly = true;
                else if (span > 29) from = addDays(to, -Math.max(span, 29));
            }
            if (monthly) {
                let y = +from.slice(0, 4), m = +from.slice(5, 7);
                const endKey = to.slice(0, 7);
                for (;;) {
                    const k = `${y}-${String(m).padStart(2, '0')}`;
                    add(k, k.slice(5, 7) + '.' + k.slice(2, 4));
                    if (k >= endKey) break;
                    m++; if (m > 12) { m = 1; y++; }
                }
                keyOf = o => dayKeyOf(orderTs(o)).slice(0, 7);
            } else {
                for (let k = from; k <= to; k = addDays(k, 1)) add(k, ddmm(k));
                keyOf = o => dayKeyOf(orderTs(o));
            }
        }
        const idx = new Map(buckets.map((b, i) => [b.key, i]));
        for (const o of orders) {
            const i = idx.get(keyOf(o));
            if (i === undefined) continue;
            buckets[i].orders++;
            buckets[i].revenue += orderTotal(o);
        }
        return buckets;
    }

    // ---------- chizish ----------
    function deltaBadge(cur, prev, label) {
        if (prev === null || prev === undefined || !(prev > 0)) return '';
        const pct = Math.round(((cur - prev) / prev) * 100);
        if (pct === 0) return `<div class="st-delta">o'zgarmagan (${esc(label)} nisbatan)</div>`;
        const cls = pct > 0 ? 'up' : 'down';
        return `<div class="st-delta ${cls}">${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% ${esc(label)} nisbatan</div>`;
    }

    function barList(rows, valueKey, valueText, subText, emptyText) {
        if (!rows.length) return `<div class="st-empty">${esc(emptyText || "Ma'lumot yo'q")}</div>`;
        const max = Math.max(...rows.map(r => r[valueKey]), 1);
        return `<ol class="st-list">` + rows.map(r => `
            <li>
                <div class="st-row">
                    <span class="st-name" title="${esc(r.name)}">${esc(r.name)}</span>
                    <span class="st-val">${esc(valueText(r))}</span>
                </div>
                <div class="st-bar"><span style="width:${Math.max(2, Math.round((r[valueKey] / max) * 100))}%"></span></div>
                ${subText ? `<div class="st-sub">${esc(subText(r))}</div>` : ''}
            </li>`).join('') + `</ol>`;
    }

    function columnChart(buckets, metric, opts = {}) {
        const vals = buckets.map(b => b[metric]);
        const max = Math.max(...vals, 1);
        const every = Math.ceil(buckets.length / (opts.maxLabels || 12));
        const peak = Math.max(...vals);
        return `<div class="st-cols" style="--n:${buckets.length}">` + buckets.map((b, i) => {
            const h = Math.round((b[metric] / max) * 100);
            const tip = `${b.label}: ${b.orders} ta buyurtma, ${fmt(b.revenue)} so'm`;
            const hot = opts.highlightPeak && peak > 0 && b[metric] === peak ? ' hot' : '';
            return `<div class="st-col" title="${esc(tip)}">
                <div class="st-col-plot"><span class="st-col-bar${hot}" style="height:${b[metric] > 0 ? Math.max(h, 3) : 0}%"></span></div>
                <div class="st-col-label">${i % every === 0 ? esc(b.label) : ''}</div>
            </div>`;
        }).join('') + `</div>`;
    }

    function render() {
        const root = document.getElementById('statsBody');
        if (!root || !statsData) return;

        const { orders, menu, labels } = statsData;
        const catNames = {}, catOfItem = new Map(), allItems = [];
        for (const [cid, c] of Object.entries(menu.categories || {})) catNames[cid] = c.name;
        for (const [cid, list] of Object.entries(menu.items || {})) {
            for (const it of list) { catOfItem.set(it.id, cid); allItems.push({ id: it.id, name: it.title || it.id, cat: cid, available: it.available !== false }); }
        }
        const ctx = { labels, catNames, catOfItem };

        const b = rangeBounds(statsRange);
        const live = orders.filter(o => o.status !== 'cancelled');
        const cur = live.filter(o => inRange(o, b.from, b.to));
        const prev = b.prevFrom ? live.filter(o => inRange(o, b.prevFrom, b.prevTo)) : null;
        const A = aggregate(cur, ctx);
        const P = prev ? aggregate(prev, ctx) : null;

        const cancelled = orders.filter(o => o.status === 'cancelled' && inRange(o, b.from, b.to)).length;
        const statusCount = {};
        for (const o of orders.filter(o => inRange(o, b.from, b.to))) statusCount[o.status || 'pending'] = (statusCount[o.status || 'pending'] || 0) + 1;

        // Toolbar holati
        document.querySelectorAll('#statsRange button').forEach(btn => btn.classList.toggle('active', btn.dataset.range === statsRange));

        if (A.count === 0) {
            root.innerHTML = `<div class="card"><div class="st-empty big">Bu davrda buyurtma yo'q.${orders.length ? ' Boshqa davrni tanlang.' : " Birinchi buyurtma kelgach, statistika shu yerda paydo bo'ladi."}</div></div>`;
            return;
        }

        const topItems = [...A.items.values()].sort((a, b2) => b2.qty - a.qty || b2.revenue - a.revenue);
        const topPlaces = [...A.places.values()].sort((a, b2) => b2.orders - a.orders || b2.revenue - a.revenue);
        const types = [...A.types.values()].sort((a, b2) => b2.orders - a.orders);
        const cats = [...A.cats.values()].sort((a, b2) => b2.qty - a.qty);
        const peakHour = A.hours.indexOf(Math.max(...A.hours));
        const peakDay = A.weekdays.indexOf(Math.max(...A.weekdays));

        // Kam sotilgan: menyudagi mavjud mahsulotlar orasidan
        const slow = allItems.filter(i => i.available)
            .map(i => ({ name: i.name, qty: A.soldById.get(i.id) || 0 }))
            .sort((a, b2) => a.qty - b2.qty).slice(0, 8);
        const neverSold = allItems.filter(i => i.available && !(A.soldById.get(i.id) > 0)).length;

        const series = buildSeries(cur, statsRange);
        const hourBuckets = A.hours.map((n, h) => ({ label: hourLabel(h), orders: n, revenue: 0 }));
        // soatlar bo'yicha tushum ham kerak bo'lgani uchun alohida hisoblaymiz
        for (const o of cur) hourBuckets[shifted(orderTs(o)).getUTCHours()].revenue += orderTotal(o);
        const weekBuckets = WEEK_ORDER.map(d => ({ label: WEEKDAYS[d].slice(0, 3), orders: A.weekdays[d], revenue: 0 }));
        for (const o of cur) { const wd = shifted(orderTs(o)).getUTCDay(); weekBuckets[WEEK_ORDER.indexOf(wd)].revenue += orderTotal(o); }

        const top = topItems[0], place = topPlaces[0];
        const avg = A.count ? Math.round(A.revenue / A.count) : 0;
        const prevAvg = P && P.count ? Math.round(P.revenue / P.count) : null;

        root.innerHTML = `
        <div class="st-hero">
            <div class="st-hero-card">
                <div class="st-hero-k">Eng ko'p ketayotgan mahsulot</div>
                <div class="st-hero-v">${esc(top.name)}</div>
                <div class="st-hero-s">${fmt(top.qty)} ta · ${top.orders} ta buyurtmada · ${fmt(top.revenue)} so'm</div>
            </div>
            <div class="st-hero-card">
                <div class="st-hero-k">Eng ko'p tanlangan joy</div>
                <div class="st-hero-v">${esc(place.name)}</div>
                <div class="st-hero-s">${place.orders} ta buyurtma · ${fmt(place.revenue)} so'm</div>
            </div>
            <div class="st-hero-card">
                <div class="st-hero-k">Eng gavjum vaqt</div>
                <div class="st-hero-v">${hourLabel(peakHour)} – ${hourLabel((peakHour + 1) % 24)}</div>
                <div class="st-hero-s">${WEEKDAYS[peakDay]} eng band kun · shu soatda ${A.hours[peakHour]} ta buyurtma</div>
            </div>
        </div>

        <div class="stats-grid st-kpis">
            <div class="stat-card"><div class="stat-value">${fmt(A.count)}</div><div class="stat-label">Buyurtmalar</div>${deltaBadge(A.count, P && P.count, b.label)}</div>
            <div class="stat-card"><div class="stat-value" title="${fmt(A.revenue)} so'm">${shortMoney(A.revenue)}</div><div class="stat-label">Tushum, so'm (xizmat haqi bilan)</div>${deltaBadge(A.revenue, P && P.revenue, b.label)}</div>
            <div class="stat-card"><div class="stat-value" title="${fmt(avg)} so'm">${shortMoney(avg)}</div><div class="stat-label">O'rtacha chek, so'm</div>${deltaBadge(avg, prevAvg, b.label)}</div>
            <div class="stat-card"><div class="stat-value">${fmt(A.portions)}</div><div class="stat-label">Sotilgan porsiyalar</div>${deltaBadge(A.portions, P && P.portions, b.label)}</div>
        </div>

        <div class="card st-block">
            <div class="card-header">
                <h2>${statsRange === 'today' ? 'Bugun soatlar bo\'yicha' : 'Kunlar bo\'yicha dinamika'}</h2>
                <div class="st-seg" id="statsMetric">
                    <button type="button" data-metric="orders" class="${statsMetric === 'orders' ? 'active' : ''}">Buyurtmalar</button>
                    <button type="button" data-metric="revenue" class="${statsMetric === 'revenue' ? 'active' : ''}">Tushum</button>
                </div>
            </div>
            ${columnChart(series, statsMetric, { maxLabels: statsRange === '30' ? 10 : 12 })}
        </div>

        <div class="st-grid-2">
            <div class="card st-block">
                <div class="card-header"><h2>Eng ko'p sotilgan mahsulotlar</h2></div>
                ${barList(topItems.slice(0, 10), 'qty', r => r.qty + ' ta', r => fmt(r.revenue) + " so'm", '')}
            </div>
            <div class="card st-block">
                <div class="card-header"><h2>Kam sotilgan mahsulotlar</h2></div>
                ${neverSold ? `<p class="st-note">${neverSold} ta mahsulot bu davrda bir marta ham sotilmagan.</p>` : ''}
                ${barList(slow.map(s => ({ ...s, inv: 0 })), 'qty', r => r.qty + ' ta', null, '')}
            </div>
        </div>

        <div class="st-grid-2">
            <div class="card st-block">
                <div class="card-header"><h2>Eng ko'p tanlangan joylar</h2></div>
                ${barList(topPlaces.slice(0, 10), 'orders', r => r.orders + ' ta', r => fmt(r.revenue) + " so'm", '')}
            </div>
            <div class="card st-block">
                <div class="card-header"><h2>Joy turlari</h2></div>
                ${barList(types, 'orders', r => `${r.orders} ta (${Math.round((r.orders / A.count) * 100)}%)`, r => fmt(r.revenue) + " so'm", '')}
                <div class="st-note" style="margin-top:14px;">Xizmat haqi jami: ${fmt(A.fee)} so'm</div>
            </div>
        </div>

        <div class="st-grid-2">
            <div class="card st-block">
                <div class="card-header"><h2>Kategoriyalar bo'yicha</h2></div>
                ${barList(cats, 'qty', r => r.qty + ' ta', r => fmt(r.revenue) + " so'm", '')}
            </div>
            <div class="card st-block">
                <div class="card-header"><h2>Hafta kunlari bo'yicha</h2></div>
                ${columnChart(weekBuckets, 'orders', { maxLabels: 7, highlightPeak: true })}
                <div class="st-note" style="margin-top:14px;">
                    ${Object.entries(statusCount).map(([s, n]) => `${esc(STATUS_LABELS[s] || s)}: ${n}`).join(' · ')}
                </div>
            </div>
        </div>

        <div class="card st-block">
            <div class="card-header"><h2>Kun davomida soatlar bo'yicha</h2></div>
            ${columnChart(hourBuckets, 'orders', { maxLabels: 12, highlightPeak: true })}
            <div class="st-note" style="margin-top:10px;">Eng gavjum soat ajratib ko'rsatilgan. ${cancelled ? `Bekor qilingan ${cancelled} ta buyurtma hisobga olinmadi.` : ''}</div>
        </div>`;

        const seg = document.getElementById('statsMetric');
        if (seg) seg.addEventListener('click', e => {
            const btn = e.target.closest('button[data-metric]');
            if (!btn) return;
            statsMetric = btn.dataset.metric;
            render();
        });
    }

    // ---------- yuklash ----------
    async function loadStatsPage(force) {
        const root = document.getElementById('statsBody');
        if (!root) return;
        if (!statsData || force) root.innerHTML = '<div class="card"><div class="st-empty big">Yuklanmoqda...</div></div>';
        try {
            const [orders, menu] = await Promise.all([apiRequest('/api/admin/orders'), apiRequest('/api/admin/menu')]);
            let labels = {};
            try {
                const cfg = await apiRequest('/api/admin/locations');
                for (const k of Object.keys(cfg || {})) if (cfg[k] && cfg[k].label) labels[k] = cfg[k].label;
            } catch (e) { /* sozlamalarga ruxsat bo'lmasa — standart nomlar */ }
            statsData = { orders: Array.isArray(orders) ? orders : [], menu: menu || {}, labels };
            render();
        } catch (e) {
            root.innerHTML = `<div class="card"><div class="st-empty big">Statistikani yuklab bo'lmadi: ${esc(e.message)}</div></div>`;
        }
    }

    function setStatsRange(range) {
        statsRange = range;
        render();
    }

    window.loadStatsPage = loadStatsPage;
    window.setStatsRange = setStatsRange;
})();
