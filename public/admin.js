// ============================================
// GLOBAL O'ZGARUVCHILAR
// ============================================

let currentSession = null;
let currentPage = 'dashboard';
let menuData = null;
let categoriesData = null;
let ordersData = null;
let currentCategory = null;

// ============================================
// DOM ELEMENTLARI
// ============================================

const loginPage = document.getElementById('loginPage');
const adminPanel = document.getElementById('adminPanel');
const loginForm = document.getElementById('loginForm');
const loginError = document.getElementById('loginError');
const passwordInput = document.getElementById('password');
const toastContainer = document.getElementById('toastContainer');

// ============================================
// YORDAMCHI FUNKSIYALAR
// ============================================

function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    
    setTimeout(() => {
        toast.remove();
    }, 3000);
}

function getApiUrl() {
    if (window.location.origin && window.location.origin !== 'null' && window.location.origin !== 'file://') {
        return window.location.origin;
    }
    return 'http://localhost:3001';
}

// ---- Buyurtma ko'rsatish yordamchilari ----
function esc(v) {
    return String(v === undefined || v === null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function money(n) { return Number(n || 0).toLocaleString('en-US') + " so'm"; }
function orderPlace(o) {
    if (o.divanNumber) return 'Divan: ' + o.divanNumber;
    if (o.tabchaNumber) return 'Tabchan: ' + o.tabchaNumber;
    if (o.kabinaNumber) return 'Kabina: ' + o.kabinaNumber;
    if (o.tableNumber) return 'Stol: ' + o.tableNumber;
    if (o.selfService) return "O'zi xizmat (olib ketish)" + (o.phone ? ' · +' + o.phone : '');
    return o.address || 'N/A';
}
// Yangi format: finalTotal / unitPrice; eski format: price (matn)
function orderPriceText(o) {
    if (o.finalTotal) return money(o.finalTotal);
    return (o.items || []).map(i => i.price).filter(Boolean).join(', ') || 'N/A';
}
async function apiRequest(endpoint, options = {}) {
    const url = `${getApiUrl()}${endpoint}`;
    
    // Always read session from localStorage for robustness
    const lsSession = localStorage.getItem('adminSession');
    const session = currentSession || lsSession;
    
    const config = {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...options.headers
        }
    };
    
    if (session) {
        config.headers.Authorization = `Bearer ${session}`;
    }
    
    try {
        const response = await fetch(url, config);
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error((data.error || `HTTP ${response.status}`) + (data.hint ? ' — ' + data.hint : ''));
        }
        
        return data;
    } catch (error) {
        console.error('API xato:', error);
        throw error;
    }
}

// ============================================
// AUTHENTICATION
// ============================================

async function login(password) {
    try {
        const data = await apiRequest('/api/admin/login', {
            method: 'POST',
            body: JSON.stringify({ password })
        });
        
        console.log('[login] Session received:', data.session ? data.session.substring(0, 10) + '...' : 'UNDEFINED');
        currentSession = data.session;
        localStorage.setItem('adminSession', data.session);
        localStorage.setItem('adminSessionExpires', data.expires);
        console.log('[login] localStorage adminSession:', localStorage.getItem('adminSession') ? 'SET' : 'NULL');
        
        showAdminPanel();
        showToast('✅ Tizimga muvaffaqiyatli kirdingiz!');
    } catch (error) {
        showLoginError(error.message);
    }
}

// ============================================
// PAROLNI BOSHQARISH
// ============================================
async function checkKvStatus() {
    const el = document.getElementById('kvStatus');
    el.style.color = 'var(--text-secondary)';
    el.textContent = '⏳ Tekshirilmoqda...';
    try {
        const d = await apiRequest('/api/admin/kv-status');
        if (!d.enabled) {
            el.textContent = d.onVercel
                ? '⚠️ KV ulanmagan: Vercel\'da o\'zgarishlar saqlanmaydi. Storage\'dan Upstash Redis ulang (KV_SETUP.md).'
                : 'ℹ️ KV ulanmagan — ma\'lumotlar shu kompyuterdagi fayllarda saqlanadi (bu kompyuterda normal).';
        } else if (d.ok) {
            el.style.color = '#27ae60';
            el.textContent = `✅ KV ishlayapti (${d.ms} ms). Buyurtmalar: ${d.ordersCount} ta (${d.ordersKB} KB), menu: ${d.menuKB} KB.`;
        } else {
            el.style.color = '#e74c3c';
            el.textContent = '❌ KV ishlamayapti: ' + (d.hint || d.message || 'noma\'lum xato') + (d.hint && d.message ? ' (texnik: ' + d.message + ')' : '');
        }
    } catch (e) {
        el.style.color = '#e74c3c';
        el.textContent = 'Tekshirib bo\'lmadi: ' + e.message;
    }
}

async function checkLegacyMenu() {
    const el = document.getElementById('legacyInfo');
    const btn = document.getElementById('legacyRestoreBtn');
    btn.style.display = 'none';
    el.style.color = 'var(--text-secondary)';
    el.textContent = '⏳ Tekshirilmoqda...';
    try {
        const d = await apiRequest('/api/admin/legacy-menu');
        if (!d.found) { el.textContent = "Eski bazada menyu topilmadi (tiklash uchun hech narsa yo'q)."; return; }
        const list = d.categories.map(c => `${c.name || c.id}: ${c.count} ta`).join(' · ');
        el.textContent = `Eski bazada ${d.total} ta mahsulot topildi. Bo'limlar: ${list || '—'}. Hozirgi menyuda: ${d.current.total} ta mahsulot.`;
        if (d.total > 0 || d.categories.length > 0) btn.style.display = '';
    } catch (e) {
        el.style.color = '#e74c3c';
        el.textContent = 'Tekshirib bo\'lmadi: ' + e.message;
    }
}

async function restoreLegacyMenu() {
    if (!confirm("Eski bazadagi mahsulotlar hozirgi menyuga qo'shilsinmi? Mavjud narsalar o'chirilmaydi.")) return;
    try {
        const d = await apiRequest('/api/admin/legacy-menu/restore', { method: 'POST' });
        showToast(`Tiklandi: ${d.addedCats} ta bo'lim, ${d.addedItems} ta mahsulot qo'shildi`);
        document.getElementById('legacyRestoreBtn').style.display = 'none';
        document.getElementById('legacyInfo').textContent = `✅ Tiklandi: ${d.addedCats} ta bo'lim va ${d.addedItems} ta mahsulot qo'shildi. Menyu bo'limini yangilab ko'ring.`;
        if (typeof loadMenuPage === 'function') loadMenuPage();
    } catch (e) {
        showToast('Tiklab bo\'lmadi: ' + e.message, 'error');
    }
}

async function mergeBundledMenu() {
    if (!confirm("Tayyor menyudagi yo'q mahsulotlar qo'shilsinmi? Mavjud narsalar o'zgarmaydi.")) return;
    const el = document.getElementById('bundledInfo');
    try {
        const d = await apiRequest('/api/admin/bundled-menu/merge', { method: 'POST' });
        el.textContent = d.addedItems || d.addedCats
            ? `✅ Qo'shildi: ${d.addedCats} ta bo'lim va ${d.addedItems} ta mahsulot. Menyu bo'limini yangilab ko'ring.`
            : "Hammasi allaqachon qo'shilgan, yangi narsa topilmadi.";
        showToast(`Qo'shildi: ${d.addedCats} bo'lim, ${d.addedItems} mahsulot`);
        if (typeof loadMenuPage === 'function') loadMenuPage();
    } catch (e) {
        showToast('Qo\'shib bo\'lmadi: ' + e.message, 'error');
    }
}

function togglePw(inputId, btn) {
    const el = document.getElementById(inputId);
    const show = el.type === 'password';
    el.type = show ? 'text' : 'password';
    btn.textContent = show ? '🙈' : '👁️';
}

async function loadPasswordInfo() {
    const info = document.getElementById('passwordInfo');
    const resetBtn = document.getElementById('pwResetBtn');
    try {
        const d = await apiRequest('/api/admin/password-info');
        const when = d.changedAt ? ' (o\'zgartirilgan: ' + new Date(d.changedAt).toLocaleString('uz-UZ') + ')' : '';
        info.textContent = d.source === 'custom'
            ? 'Hozir panelda o\'rnatilgan parol ishlatilmoqda' + when + '.'
            : 'Hozir .env dagi ADMIN_PASSWORD ishlatilmoqda. Pastdan yangi parol o\'rnatishingiz mumkin.';
        if (!d.persistent) info.textContent += ' ⚠️ Vercel\'da parolni saqlash uchun KV/Redis ulang.';
        resetBtn.disabled = d.source !== 'custom' || !d.envFallbackAvailable;
        resetBtn.title = d.source !== 'custom' ? 'Panelda o\'rnatilgan parol yo\'q'
            : (!d.envFallbackAvailable ? '.env da ADMIN_PASSWORD yo\'q — avval uni qo\'shing' : '');
    } catch (e) {
        info.textContent = 'Ma\'lumotni olib bo\'lmadi: ' + e.message;
    }
}

function applyNewSession(data) {
    if (data && data.session) {
        currentSession = data.session;
        localStorage.setItem('adminSession', data.session);
        if (data.expires) localStorage.setItem('adminSessionExpires', data.expires);
    }
}

async function changePassword() {
    const cur = document.getElementById('pwCurrent').value;
    const nw = document.getElementById('pwNew').value;
    const rp = document.getElementById('pwRepeat').value;
    if (!cur || !nw) { showToast('Joriy va yangi parolni kiriting', 'error'); return; }
    if (nw.length < 6) { showToast('Yangi parol kamida 6 ta belgi bo\'lsin', 'error'); return; }
    if (nw !== rp) { showToast('Yangi parollar bir xil emas', 'error'); return; }
    try {
        const data = await apiRequest('/api/admin/password', { method: 'POST', body: JSON.stringify({ currentPassword: cur, newPassword: nw }) });
        applyNewSession(data);
        ['pwCurrent', 'pwNew', 'pwRepeat'].forEach(id => { const e = document.getElementById(id); e.value = ''; e.type = 'password'; });
        showToast('✅ Parol o\'zgartirildi!');
        loadPasswordInfo();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function resetPassword() {
    const cur = document.getElementById('pwCurrent').value;
    if (!cur) { showToast('Avval "Joriy parol" maydoniga parolni kiriting', 'error'); return; }
    if (!confirm('Panelda saqlangan parol o\'chiriladi va .env dagi ADMIN_PASSWORD ishlatiladi. Davom etasizmi?')) return;
    try {
        const data = await apiRequest('/api/admin/password/reset', { method: 'POST', body: JSON.stringify({ currentPassword: cur }) });
        applyNewSession(data);
        document.getElementById('pwCurrent').value = '';
        showToast('✅ Saqlangan parol o\'chirildi (.env dagi parolga qaytildi)');
        loadPasswordInfo();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

function logout() {
    console.log('[logout] Called - clearing session');
    currentSession = null;
    localStorage.removeItem('adminSession');
    localStorage.removeItem('adminSessionExpires');
    
    loginPage.style.display = 'flex';
    adminPanel.style.display = 'none';
    passwordInput.value = '';
    
    showToast('👋 Tizimdan chiqdingiz');
}

async function checkSession() {
    const session = localStorage.getItem('adminSession');
    const expires = localStorage.getItem('adminSessionExpires');
    
    if (session && expires) {
        // Sessions are stored in server memory and reset on restart, so we MUST
        // verify with the server instead of trusting the local expiry timestamp.
        try {
            const res = await fetch('/api/admin/check', {
                headers: { 'Authorization': 'Bearer ' + session }
            });
            if (res.ok) {
                const data = await res.json();
                currentSession = session;
                // Ogohlantirish faqat production (Vercel) muhitida, KV majburiy
                // bo'lganda va u ulanmagan holatda ko'rsatiladi. Lokalda fayl
                // saqlash yetarli, shuning uchun qizil banner chiqmaydi.
                if (data.kvRequired && data.kvEnabled === false) {
                    showKvWarning();
                } else {
                    hideKvWarning();
                }
                showAdminPanel();
                return true;
            }
        } catch (e) {
            console.log('[checkSession] Server verification failed:', e);
        }
        // Session invalid/expired server-side (e.g. after restart) → clear and show login
        localStorage.removeItem('adminSession');
        localStorage.removeItem('adminSessionExpires');
    }
    return false;
}

// Vercel KV ulanmaganligi haqida ogohlantirish (o'zgarishlar saqlanmaydi)
function showKvWarning() {
    let banner = document.getElementById('kvWarningBanner');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'kvWarningBanner';
        banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999;background:#e74c3c;color:#fff;padding:10px 16px;font-size:14px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.2)';
        document.body.appendChild(banner);
    }
    banner.innerHTML = '⚠️ Diqqat: Vercel KV ulangan emas! Admin o\'zgarishlari (mahsulot qo\'shish/o\'zgartirish/o\'chirish) saqlanmaydi. KV_SETUP.md qo\'llanmasiga qarang.';
}

function hideKvWarning() {
    const banner = document.getElementById('kvWarningBanner');
    if (banner) banner.remove();
}

function showLoginError(message) {
    loginError.textContent = message;
    loginError.style.display = 'block';
}

function showAdminPanel() {
    loginPage.style.display = 'none';
    adminPanel.style.display = 'block';
    loadDashboard();
    checkKvBanner();
}

// Saqlash bazasi (KV) ishlamasa, o'zgarishlar saqlanmasligini oldindan ko'rsatamiz
// (aks holda o'zgarishlar "saqlandi" deb ko'rinib, keyin yo'qolib qolardi).
async function checkKvBanner() {
    const el = document.getElementById('kvBanner');
    if (!el) return;
    try {
        const d = await apiRequest('/api/admin/kv-status');
        if (d.onVercel && !d.enabled) {
            el.textContent = "⚠️ Saqlash bazasi (KV) ulanmagan: admin paneldagi o'zgarishlar saqlanmaydi (server qayta ishga tushganda yo'qoladi). Vercel → Storage → Upstash Redis ni KV prefiksi bilan ulang va Redeploy qiling.";
            el.style.display = 'block';
        } else if (d.enabled && !d.ok) {
            el.textContent = "⚠️ Saqlash bazasi (KV) ishlamayapti: " + (d.hint || d.message || "noma'lum xato") + " O'zgarishlar saqlanmasligi mumkin — Sozlamalar → «KV ni tekshirish».";
            el.style.display = 'block';
        } else {
            el.style.display = 'none';
        }
    } catch (e) {
        el.style.display = 'none';
    }
}

// ============================================
// NAVIGATION
// ============================================

function showPage(pageName) {
    currentPage = pageName;
    
    // Update nav links
    document.querySelectorAll('.nav-link').forEach(link => {
        link.classList.toggle('active', link.dataset.page === pageName);
    });
    
    // Show/hide pages
    document.querySelectorAll('.page-content').forEach(page => {
        page.classList.add('hidden');
    });
    
    const pageElement = document.getElementById(`${pageName}Page`);
    if (pageElement) {
        pageElement.classList.remove('hidden');
    }
    
    // Load page data
    switch (pageName) {
        case 'dashboard':
            loadDashboard();
            break;
        case 'menu':
            loadMenuPage();
            break;
        case 'categories':
            loadCategoriesPage();
            break;
        case 'orders':
            loadOrdersPage();
            break;
        case 'locations':
            loadLocationsPage();
            break;
        case 'stats':
            if (typeof loadStatsPage === 'function') loadStatsPage();
            break;
        case 'settings':
            loadPasswordInfo();
            break;
    }
}

// ============================================
// DASHBOARD
// ============================================

async function loadDashboard() {
    try {
        // Load menu data
        menuData = await apiRequest('/api/admin/menu');
        
        // Calculate stats
        let totalItems = 0;
        let availableItems = 0;
        
        for (const category in menuData.items) {
            totalItems += menuData.items[category].length;
            availableItems += menuData.items[category].filter(item => item.available !== false).length;
        }
        
        const totalCategories = Object.keys(menuData.categories || {}).length;
        
        // Update stats
        document.getElementById('totalItems').textContent = totalItems;
        document.getElementById('totalCategories').textContent = totalCategories;
        document.getElementById('availableItems').textContent = availableItems;
        
        // Load orders
        try {
            ordersData = await apiRequest('/api/admin/orders');
            document.getElementById('totalOrders').textContent = ordersData.length;
            
            // Show recent orders
            const recentOrders = ordersData.slice(-5).reverse();
            const tbody = document.getElementById('recentOrdersTable');
            
            if (recentOrders.length === 0) {
                tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: var(--text-secondary);">Hozircha buyurtmalar yo\'q</td></tr>';
            } else {
                tbody.innerHTML = recentOrders.map(order => `
                    <tr>
                        <td>${esc(order.id?.slice(-8) || 'N/A')}</td>
                        <td>${esc(order.items?.map(i => i.product).join(', ') || 'N/A')}</td>
                        <td>${esc(order.items?.map(i => i.quantity).join(', ') || '0')}</td>
                        <td>${esc(orderPriceText(order))}</td>
                        <td>${order.timestamp ? new Date(order.timestamp).toLocaleString('uz-UZ') : 'N/A'}</td>
                        <td><span class="badge badge-${order.status === 'completed' ? 'success' : order.status === 'cancelled' ? 'danger' : 'warning'}">${order.status || 'kutilmoqda'}</span></td>
                    </tr>
                `).join('');
            }
        } catch (e) {
            document.getElementById('totalOrders').textContent = '0';
        }
    } catch (error) {
        console.error('Dashboard yuklash xatosi:', error);
        showToast('Dashboard yuklashda xatolik: ' + error.message, 'error');
    }
}

// ============================================
// MENU MANAGEMENT
// ============================================

async function loadMenuPage() {
    try {
        menuData = await apiRequest('/api/admin/menu');
        categoriesData = menuData.categories || {};
        
        // Generate tabs
        const tabsContainer = document.getElementById('menuTabs');
        tabsContainer.innerHTML = Object.keys(categoriesData).map(cat => `
            <button class="tab ${cat === currentCategory ? 'active' : ''}" data-category="${cat}" onclick="selectMenuCategory('${cat}')">
                ${esc(categoriesData[cat].name)}
            </button>
        `).join('');
        
        // Select first category if none selected
        if (!currentCategory || !categoriesData[currentCategory]) {
            currentCategory = Object.keys(categoriesData)[0];
        }
        
        // Load items for selected category
        loadMenuItems(currentCategory);
    } catch (error) {
        console.error('Menu yuklash xatosi:', error);
        showToast('Menu yuklashda xatolik: ' + error.message, 'error');
    }
}

function selectMenuCategory(category) {
    currentCategory = category;
    
    // Update active tab
    document.querySelectorAll('#menuTabs .tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.category === category);
    });
    
    loadMenuItems(category);
}

async function loadMenuItems(category) {
    const container = document.getElementById('menuTabContent');
    const items = menuData.items[category] || [];
    
    if (items.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📭</div>
                <p>Bu kategoriyada mahsulotlar yo'q</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = `
        <div class="table-container">
            <table>
                <thead>
                    <tr>
                        <th>Rasm</th>
                        <th>Nomi</th>
                        <th>Tavsif</th>
                        <th>Narx</th>
                        <th>Holat</th>
                        <th>Amallar</th>
                    </tr>
                </thead>
                <tbody>
                    ${items.map(item => `
                        <tr>
                            <td>
                                ${item.image ? 
                                    `<img src="${item.image}" class="image-preview" alt="${item.title}" onerror="this.style.display='none'">` :
                                    `<div class="image-preview-placeholder">🍽️</div>`
                                }
                            </td>
                            <td><strong>${esc(item.title)}</strong></td>
                            <td>${item.description?.slice(0, 50) || '-'}${item.description?.length > 50 ? '...' : ''}</td>
                            <td>${item.price}</td>
                            <td>
                                <span class="badge badge-${item.available ? 'success' : 'danger'}">
                                    ${item.available ? 'Mavjud' : 'Tugagan'}
                                </span>
                            </td>
                            <td>
                                <div class="actions">
                                    <button class="btn btn-sm btn-secondary" onclick="editItem('${item.id}')">✏️</button>
                                    <button class="btn btn-sm btn-danger" onclick="deleteItem('${item.id}')">🗑️</button>
                                </div>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

function openItemModal(itemId = null) {
    const modal = document.getElementById('itemModal');
    const form = document.getElementById('itemForm');
    const title = document.getElementById('itemModalTitle');
    
    // Populate category select
    const categorySelect = document.getElementById('itemCategory');
    categorySelect.innerHTML = Object.keys(categoriesData).map(cat => 
        `<option value="${esc(cat)}">${esc(categoriesData[cat].name)}</option>`
    ).join('');
    
    if (itemId) {
        // Edit mode
        title.textContent = 'Mahsulotni tahrirlash';
        const item = findItemById(itemId);
        if (item) {
            document.getElementById('itemId').value = item.id;
            document.getElementById('itemCategory').value = item.category;
            document.getElementById('itemTitle').value = item.title;
            document.getElementById('itemDescription').value = item.description || '';
            document.getElementById('itemPrice').value = item.price;
            document.getElementById('itemImage').value = item.image || '';
            document.getElementById('itemHasSizes').checked = item.hasSizes || false;
            document.getElementById('itemHasWeight').checked = item.hasWeight || false;
            document.getElementById('itemAvailable').checked = item.available !== false;
            document.getElementById('itemSizes').value = sizesToText(item.sizes);
            document.getElementById('itemMinWeight').value = item.minWeight || 300;
        }
    } else {
        // Create mode
        title.textContent = 'Yangi mahsulot';
        form.reset();
        document.getElementById('itemId').value = '';
        document.getElementById('itemCategory').value = currentCategory || Object.keys(categoriesData)[0];
        document.getElementById('itemAvailable').checked = true;
        document.getElementById('itemSizes').value = '';
        document.getElementById('itemMinWeight').value = 300;
    }
    toggleItemOptions();
    
    modal.classList.add('active');
}

// Hajm / og'irlik maydonlarini ko'rsatish (ikkalasi bir vaqtda bo'lmaydi)
function toggleItemOptions(changed) {
    const sizes = document.getElementById('itemHasSizes');
    const weight = document.getElementById('itemHasWeight');
    if (changed === 'sizes' && sizes.checked) weight.checked = false;
    if (changed === 'weight' && weight.checked) sizes.checked = false;
    document.getElementById('itemSizesGroup').style.display = sizes.checked ? 'block' : 'none';
    document.getElementById('itemWeightGroup').style.display = weight.checked ? 'block' : 'none';
}

// {key:{desc,price}} -> "nomi | narxi" qatorlari
function sizesToText(sizes) {
    if (!sizes || typeof sizes !== 'object') return '';
    return Object.keys(sizes).map(k => `${sizes[k].desc || k} | ${sizes[k].price}`).join('\n');
}

// "nomi | narxi" qatorlari -> {key:{desc,price}}; eski kalitlar (masalan 0.5l) saqlanadi
function textToSizes(text, previous) {
    const result = {};
    const prev = previous && typeof previous === 'object' ? previous : {};
    for (const line of String(text || '').split('\n')) {
        if (!line.trim()) continue;
        const parts = line.split('|');
        if (parts.length < 2) return { error: `"${line.trim()}" — "nomi | narxi" ko'rinishida yozing` };
        const name = parts[0].trim();
        const price = parseInt(parts.slice(1).join('|').replace(/[^\d]/g, ''), 10) || 0;
        if (!name || price <= 0) return { error: `"${line.trim()}" — nom yoki narx noto'g'ri` };
        const existing = Object.keys(prev).find(k => (prev[k].desc || k) === name);
        let key = existing || name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'v' + (Object.keys(result).length + 1);
        while (result[key]) key += '_';
        result[key] = { desc: name, price };
    }
    return { sizes: result };
}

function closeItemModal() {
    document.getElementById('itemModal').classList.remove('active');
}

function findItemById(itemId) {
    for (const category in menuData.items) {
        const item = menuData.items[category].find(i => i.id === itemId);
        if (item) {
            return { ...item, category };
        }
    }
    return null;
}

async function saveItem() {
    const id = document.getElementById('itemId').value;
    const category = document.getElementById('itemCategory').value;
    const title = document.getElementById('itemTitle').value;
    const description = document.getElementById('itemDescription').value;
    const price = document.getElementById('itemPrice').value;
    const image = document.getElementById('itemImage').value;
    const hasSizes = document.getElementById('itemHasSizes').checked;
    const hasWeight = document.getElementById('itemHasWeight').checked;
    const available = document.getElementById('itemAvailable').checked;
    
    if (!title || !price) {
        showToast('Iltimos, barcha majburiy maydonlarni to\'ldiring', 'error');
        return;
    }
    
    let priceText = price;
    let sizes;
    let minWeight;
    if (hasSizes) {
        const previous = id ? (findItemById(id) || {}).sizes : null;
        const parsed = textToSizes(document.getElementById('itemSizes').value, previous);
        if (parsed.error || Object.keys(parsed.sizes).length === 0) {
            showToast(parsed.error || 'Hajm variantlarini kiriting (masalan: Yarim | 35000)', 'error');
            return;
        }
        sizes = parsed.sizes;
        // Asosiy narx — birinchi hajmning narxi
        priceText = Number(Object.values(sizes)[0].price).toLocaleString('en-US') + " so'm";
    }
    if (hasWeight) {
        minWeight = parseInt(document.getElementById('itemMinWeight').value, 10) || 300;
        if (minWeight < 50) { showToast('Minimal og\'irlik kamida 50 gramm bo\'lsin', 'error'); return; }
    }
    
    const priceValue = parseInt(priceText.replace(/[^\d]/g, '')) || 0;
    if (priceValue <= 0) {
        showToast('Narx noto\'g\'ri', 'error');
        return;
    }
    
    try {
        if (id) {
            // Update existing item
            await apiRequest(`/api/admin/menu/${id}`, {
                method: 'PUT',
                body: JSON.stringify({
                    category,
                    title,
                    description,
                    price: priceText,
                    priceValue,
                    image,
                    hasSizes,
                    ...(hasSizes ? { sizes } : {}),
                    hasWeight,
                    ...(hasWeight ? { minWeight, baseWeight: 1000 } : {}),
                    available
                })
            });
            showToast('✅ Mahsulot muvaffaqiyatli yangilandi!');
        } else {
            // Create new item
            await apiRequest('/api/admin/menu', {
                method: 'POST',
                body: JSON.stringify({
                    category,
                    title,
                    description,
                    price: priceText,
                    priceValue,
                    image,
                    hasSizes,
                    ...(hasSizes ? { sizes } : {}),
                    hasWeight,
                    ...(hasWeight ? { minWeight, baseWeight: 1000 } : {}),
                    available
                })
            });
            showToast('✅ Yangi mahsulot qo\'shildi!');
        }
        
        closeItemModal();
        // Serverdagi yangilangan ma'lumotlarni olish (keshdagi eski menuData o'rniga)
        menuData = await apiRequest('/api/admin/menu');
        loadMenuItems(category);
        loadDashboard();
        // Saytdagi menu o'zi yangilanadi (sahifa qayta ochilganda yoki ~1 daqiqada) — adminni chiqarib yuborish shart emas.
    } catch (error) {
        showToast('Xatolik: ' + error.message, 'error');
    }
}

async function editItem(itemId) {
    openItemModal(itemId);
}

async function deleteItem(itemId) {
    if (!confirm('Haqiqatan ham bu mahsulotni o\'chirmoqchimisiz?')) {
        return;
    }
    
    try {
        const item = findItemById(itemId);
        await apiRequest(`/api/admin/menu/${itemId}`, {
            method: 'DELETE'
        });
        
        showToast('✅ Mahsulot o\'chirildi!');
        // Serverdagi yangilangan ma'lumotlarni olish (keshdagi eski menuData o'rniga)
        menuData = await apiRequest('/api/admin/menu');
        loadMenuItems(item?.category || currentCategory);
        loadDashboard();
        // Saytdagi menu o'zi yangilanadi (sahifa qayta ochilganda yoki ~1 daqiqada) — adminni chiqarib yuborish shart emas.
    } catch (error) {
        showToast('Xatolik: ' + error.message, 'error');
    }
}

// ============================================
// CATEGORIES MANAGEMENT
// ============================================

async function loadCategoriesPage() {
    try {
        menuData = await apiRequest('/api/admin/menu');
        categoriesData = menuData.categories || {};
        
        const tbody = document.getElementById('categoriesTable');
        
        if (Object.keys(categoriesData).length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-secondary);">Hozircha kategoriyalar yo\'q</td></tr>';
            return;
        }
        
        tbody.innerHTML = Object.entries(categoriesData).map(([id, cat]) => {
            const itemCount = (menuData.items[id] || []).length;
            return `
                <tr>
                    <td><code>${id}</code></td>
                    <td>${esc(cat.icon)} ${esc(cat.name)}</td>
                    <td>${cat.icon}</td>
                    <td>${itemCount}</td>
                    <td>
                        <div class="actions">
                            <button class="btn btn-sm btn-secondary" onclick="editCategory('${id}')">✏️</button>
                            <button class="btn btn-sm btn-danger" onclick="deleteCategory('${id}')">🗑️</button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    } catch (error) {
        console.error('Kategoriyalar yuklash xatosi:', error);
        showToast('Kategoriyalar yuklashda xatolik: ' + error.message, 'error');
    }
}

function openCategoryModal(categoryId = null) {
    const modal = document.getElementById('categoryModal');
    const title = document.getElementById('categoryModalTitle');
    
    if (categoryId) {
        title.textContent = 'Kategoriyani tahrirlash';
        const cat = categoriesData[categoryId];
        document.getElementById('categoryId').value = categoryId;
        document.getElementById('categoryName').value = cat.name;
        document.getElementById('categoryIcon').value = cat.icon || '';
    } else {
        title.textContent = 'Yangi kategoriya';
        document.getElementById('categoryForm').reset();
        document.getElementById('categoryId').value = '';
    }
    
    modal.classList.add('active');
}

function closeCategoryModal() {
    document.getElementById('categoryModal').classList.remove('active');
}

async function saveCategory() {
    const id = document.getElementById('categoryId').value;
    const name = document.getElementById('categoryName').value;
    const icon = document.getElementById('categoryIcon').value || '🍽️';
    
    if (!name) {
        showToast('Iltimos, kategoriya nomini kiriting', 'error');
        return;
    }
    
    try {
        if (id) {
            await apiRequest(`/api/admin/categories/${id}`, {
                method: 'PUT',
                body: JSON.stringify({ name, icon })
            });
            showToast('✅ Kategoriya yangilandi!');
        } else {
            await apiRequest('/api/admin/categories', {
                method: 'POST',
                body: JSON.stringify({ name, icon })
            });
            showToast('✅ Yangi kategoriya qo\'shildi!');
        }
        
        closeCategoryModal();
        // Serverdagi yangilangan ma'lumotlarni olish (keshdagi eski menuData o'rniga)
        menuData = await apiRequest('/api/admin/menu');
        loadCategoriesPage();
        loadDashboard();
    } catch (error) {
        showToast('Xatolik: ' + error.message, 'error');
    }
}

function editCategory(categoryId) {
    openCategoryModal(categoryId);
}

async function deleteCategory(categoryId) {
    if (!confirm('Haqiqatan ham bu kategoriyani o\'chirmoqchimisiz? Bunga tegishli barcha mahsulotlar ham o\'chiriladi va saytdagi menudan yo\'qoladi!')) {
        return;
    }
    
    try {
        await apiRequest(`/api/admin/categories/${categoryId}`, {
            method: 'DELETE'
        });
        
        showToast('✅ Kategoriya o\'chirildi!');
        // Serverdagi yangilangan ma'lumotlarni olish (keshdagi eski menuData o'rniga)
        menuData = await apiRequest('/api/admin/menu');
        loadCategoriesPage();
        loadDashboard();
    } catch (error) {
        showToast('Xatolik: ' + error.message, 'error');
    }
}

// ============================================
// ORDERS MANAGEMENT
// ============================================

let knownOrderIds = null;
let ordersPollTimer = null;

// Buyurtmalar sahifasi ochiq turganda yangi buyurtmalarni avtomatik yangilab turadi
function startOrdersPolling() {
    if (ordersPollTimer) return;
    ordersPollTimer = setInterval(() => {
        const page = document.getElementById('ordersPage');
        if (document.hidden || !page || page.classList.contains('hidden')) return;
        loadOrdersPage(true);
    }, 15000);
}

async function loadOrdersPage(silent = false) {
    try {
        ordersData = await apiRequest('/api/admin/orders');

        // Yangi buyurtma kelganda xabar beramiz
        const ids = new Set(ordersData.map(o => o.id));
        if (knownOrderIds && silent) {
            const fresh = ordersData.filter(o => !knownOrderIds.has(o.id)).length;
            if (fresh > 0) {
                showToast(`🔔 Yangi buyurtma: ${fresh} ta`);
                try {
                    const ctx = new (window.AudioContext || window.webkitAudioContext)();
                    const osc = ctx.createOscillator();
                    osc.connect(ctx.destination);
                    osc.frequency.value = 880;
                    osc.start();
                    setTimeout(() => { osc.stop(); ctx.close(); }, 250);
                } catch (e) { /* ovoz ixtiyoriy */ }
            }
        }
        knownOrderIds = ids;
        startOrdersPolling();
        
        const tbody = document.getElementById('ordersTable');
        
        if (ordersData.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" style="text-align: center; color: var(--text-secondary);">Hozircha buyurtmalar yo\'q</td></tr>';
            return;
        }
        
        tbody.innerHTML = ordersData.slice().reverse().map(order => `
            <tr>
                <td><code>${esc(order.id?.slice(-8) || 'N/A')}</code></td>
                <td>${order.items?.map(i => esc(i.product)).join('<br>') || 'N/A'}</td>
                <td>${order.items?.map(i => esc(i.quantity)).join('<br>') || '0'}</td>
                <td>${esc(orderPriceText(order))}</td>
                <td>${esc(orderPlace(order))}</td>
                <td>${order.timestamp ? new Date(order.timestamp).toLocaleString('uz-UZ') : 'N/A'}</td>
                <td>
                    <select onchange="updateOrderStatus('${order.id}', this.value)" style="padding: 4px 8px; background: var(--input-bg); color: var(--text); border: 1px solid var(--border); border-radius: 4px;">
                        <option value="pending" ${order.status === 'pending' ? 'selected' : ''}>Kutilmoqda</option>
                        <option value="processing" ${order.status === 'processing' ? 'selected' : ''}>Jarayonda</option>
                        <option value="completed" ${order.status === 'completed' ? 'selected' : ''}>Bajarildi</option>
                        <option value="cancelled" ${order.status === 'cancelled' ? 'selected' : ''}>Bekor qilindi</option>
                    </select>
                </td>
                <td>
                    <button class="btn btn-sm btn-secondary" onclick="viewOrder('${order.id}')">👁️</button>
                    <button class="btn btn-sm btn-danger" onclick="deleteOrder('${order.id}')">🗑️</button>
                </td>
            </tr>
        `).join('');
    } catch (error) {
        console.error('Buyurtmalar yuklash xatosi:', error);
        showToast('Buyurtmalar yuklashda xatolik: ' + error.message, 'error');
    }
}

async function updateOrderStatus(orderId, status) {
    try {
        await apiRequest(`/api/admin/orders/${orderId}`, {
            method: 'PUT',
            body: JSON.stringify({ status })
        });
        showToast('✅ Buyurtma holati yangilandi!');
    } catch (error) {
        showToast('Xatolik: ' + error.message, 'error');
    }
}

async function deleteOrder(orderId) {
    if (!confirm('Buyurtmani o\'chirishni tasdiqlaysizmi?')) return;
    try {
        await apiRequest(`/api/admin/orders/${orderId}`, {
            method: 'DELETE'
        });
        showToast('✅ Buyurtma o\'chirildi!');
        loadOrdersPage();
    } catch (error) {
        showToast('Xatolik: ' + error.message, 'error');
    }
}

function viewOrder(orderId) {
    const order = ordersData.find(o => o.id === orderId);
    if (!order) return;
    
    const message = `
Buyurtma ma'lumotlari:
━━━━━━━━━━━━━━━━━━
ID: ${order.id}
Mahsulotlar:
${order.items?.map(i => `  • ${i.product} × ${i.quantity}` + (i.lineTotal ? ` = ${money(i.lineTotal)}` : '')).join('\n') || 'N/A'}
Jami: ${orderPriceText(order)}${order.serviceFee ? ` (xizmat haqi ${money(order.serviceFee)} bilan)` : ''}
Joylashuv: ${orderPlace(order)}${order.selfService && order.phone ? '\nTelefon (olib ketishda aytadi): +' + order.phone : ''}
Vaqt: ${order.timestamp ? new Date(order.timestamp).toLocaleString('uz-UZ') : 'N/A'}
Holat: ${order.status || 'kutilmoqda'}
    `.trim();
    
    alert(message);
}

// ============================================
// EVENT LISTENERS
// ============================================

// Login form
loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    console.log('[loginForm] Submit event fired');
    const password = passwordInput.value;
    console.log('[loginForm] Password length:', password ? password.length : 0);
    if (password) {
        login(password);
    }
});

// Navigation
document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', (e) => {
        e.preventDefault();
        const page = link.dataset.page;
        if (page) {
            showPage(page);
        }
    });
});

// Close modals on overlay click
document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
            overlay.classList.remove('active');
        }
    });
});

// ============================================
// INITIALIZATION
// ============================================

document.addEventListener('DOMContentLoaded', async () => {
    // Check for existing session (checkSession is async and shows panel if valid)
    const hasSession = await checkSession();
    if (!hasSession) {
        loginPage.style.display = 'flex';
        adminPanel.style.display = 'none';
    }
});


// ============================================
// JOYLASHUV SOZLAMALARI
// ============================================
const LOC_META = {
    stol:   { icon: '🍽️', hint: 'Zaldagi stollar' },
    kabina: { icon: '🚪', hint: 'Alohida kabinalar' },
    tabcha: { icon: '🛏️', hint: 'Tabchan (karavot)lar' },
    divan:  { icon: '🛋️', hint: 'Divanlar' },
    self:   { icon: '🚶', hint: 'Mijoz o\'zi xizmat qiladi / olib ketadi' }
};

async function loadLocationsPage() {
    const box = document.getElementById('locRows');
    try {
        const cfg = await apiRequest('/api/admin/locations');
        box.innerHTML = Object.keys(LOC_META).map(key => {
            const c = cfg[key] || {};
            const m = LOC_META[key];
            const extra = key === 'self'
                ? `<label style="display:flex; align-items:center; gap:8px; margin:0;"><input type="checkbox" id="loc_nofee_self" ${c.noFee !== false ? 'checked' : ''}> Xizmat haqi (8%) olinmasin</label>`
                : `<label style="display:flex; align-items:center; gap:8px; margin:0;">Joylar soni: <input type="number" id="loc_max_${key}" min="1" max="99" value="${esc(c.max)}" style="width:90px;"></label>`;
            return `<div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap; padding:14px 16px; border:1px solid var(--border, #e5e7eb); border-radius:12px;">
                <label style="display:flex; align-items:center; gap:10px; margin:0; min-width:150px; font-weight:600;">
                    <input type="checkbox" id="loc_enabled_${key}" ${c.enabled ? 'checked' : ''}> ${m.icon} ${esc(m.hint)}
                </label>
                <label style="display:flex; align-items:center; gap:8px; margin:0; flex:1; min-width:200px;">Nomi:
                    <input type="text" id="loc_label_${key}" maxlength="40" value="${esc(c.label)}" style="flex:1;">
                </label>
                ${extra}
            </div>`;
        }).join('');
    } catch (e) {
        box.textContent = '';
        showToast('❌ ' + e.message, 'error');
    }
}

async function saveLocations() {
    const payload = {};
    for (const key of Object.keys(LOC_META)) {
        const item = {
            enabled: document.getElementById('loc_enabled_' + key).checked,
            label: document.getElementById('loc_label_' + key).value.trim()
        };
        if (key === 'self') item.noFee = document.getElementById('loc_nofee_self').checked;
        else item.max = parseInt(document.getElementById('loc_max_' + key).value, 10);
        payload[key] = item;
    }
    if (!Object.values(payload).some(p => p.enabled)) { showToast('Kamida bitta joylashuv turi yoqilgan bo\'lsin', 'error'); return; }
    try {
        await apiRequest('/api/admin/locations', { method: 'PUT', body: JSON.stringify(payload) });
        showToast('✅ Joylashuv sozlamalari saqlandi!');
        loadLocationsPage();
    } catch (e) {
        showToast('❌ ' + e.message, 'error');
    }
}
