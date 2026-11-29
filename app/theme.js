// ============================================================
// theme.js - Giao diện: chế độ sáng/tối, màu chủ đạo, cỡ chữ
//
// Cách hoạt động (không phải sửa từng class trong các trang cũ):
//   1. Tailwind được cấu hình lại để màu "emerald" đọc từ biến CSS
//      (--ac-50 ... --ac-950). Toàn bộ class emerald-* hiện có tự đổi
//      theo màu chủ đạo người dùng chọn.
//   2. Chế độ tối: thêm class "dark" vào <html>, các luật CSS bên dưới
//      ghi đè những class màu sáng đang dùng (bg-white, text-slate-800...).
//   3. Cỡ chữ: đổi font-size của <html> (Tailwind dùng đơn vị rem nên
//      chữ và khoảng cách đều co giãn theo).
//   4. Script khởi tạo chạy ngay trong <head> nên không bị "nháy" giao diện.
//
// Dùng: đặt ${themeHead(req.user)} NGAY SAU thẻ <script src="https://cdn.tailwindcss.com">
// ============================================================

const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

// Bảng màu lấy từ Tailwind v3 (theo thứ tự SHADES)
const PALETTES = {
    emerald: ['#ecfdf5', '#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857', '#065f46', '#064e3b', '#022c22'],
    teal:    ['#f0fdfa', '#ccfbf1', '#99f6e4', '#5eead4', '#2dd4bf', '#14b8a6', '#0d9488', '#0f766e', '#115e59', '#134e4a', '#042f2e'],
    blue:    ['#eff6ff', '#dbeafe', '#bfdbfe', '#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#1d4ed8', '#1e40af', '#1e3a8a', '#172554'],
    violet:  ['#f5f3ff', '#ede9fe', '#ddd6fe', '#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#6d28d9', '#5b21b6', '#4c1d95', '#2e1065'],
    rose:    ['#fff1f2', '#ffe4e6', '#fecdd3', '#fda4af', '#fb7185', '#f43f5e', '#e11d48', '#be123c', '#9f1239', '#881337', '#4c0519'],
    orange:  ['#fff7ed', '#ffedd5', '#fed7aa', '#fdba74', '#fb923c', '#f97316', '#ea580c', '#c2410c', '#9a3412', '#7c2d12', '#431407']
};

const ACCENT_LABELS = {
    emerald: 'Xanh lá',
    teal: 'Xanh ngọc',
    blue: 'Xanh dương',
    violet: 'Tím',
    rose: 'Đỏ hồng',
    orange: 'Cam'
};

const MODES = ['light', 'dark', 'system'];
const SIZES = { small: 14, medium: 16, large: 18, xlarge: 20 }; // px của <html>
const DEFAULTS = { mode: 'light', accent: 'emerald', size: 'medium' };

// Chỉ nhận giá trị nằm trong danh sách cho phép, sai thì dùng mặc định
function sanitize(t) {
    t = t || {};
    return {
        mode: MODES.includes(t.mode) ? t.mode : DEFAULTS.mode,
        accent: Object.prototype.hasOwnProperty.call(PALETTES, t.accent) ? t.accent : DEFAULTS.accent,
        size: Object.prototype.hasOwnProperty.call(SIZES, t.size) ? t.size : DEFAULTS.size
    };
}

// Các luật ghi đè cho chế độ tối (chỉ có hiệu lực khi <html class="dark">)
const DARK_CSS = `
html.dark { color-scheme: dark; }
html.dark body { background-color: #0f172a; color: #e2e8f0; }
html.dark ::placeholder { color: #64748b; }

/* Nền */
html.dark .bg-white { background-color: #1e293b; }
html.dark .bg-\\[\\#f0fdf4\\] { background-color: #0f172a; }
html.dark .focus\\:bg-white:focus { background-color: #0f172a; }
html.dark .bg-slate-50, html.dark .bg-slate-50\\/50, html.dark .hover\\:bg-slate-50:hover { background-color: #1a2539; }
html.dark .bg-slate-100, html.dark .hover\\:bg-slate-100:hover { background-color: #273449; }
html.dark .bg-slate-800 { background-color: #475569; }
html.dark .hover\\:bg-slate-900:hover { background-color: #64748b; }
html.dark nav.bg-emerald-700 { background-color: rgb(var(--ac-900)); }

/* Chữ */
html.dark .text-slate-900 { color: #f8fafc; }
html.dark .text-slate-800 { color: #f1f5f9; }
html.dark .text-slate-700, html.dark .hover\\:text-slate-700:hover { color: #e2e8f0; }
html.dark .text-slate-600 { color: #cbd5e1; }
html.dark .text-slate-500 { color: #94a3b8; }
html.dark .text-emerald-600, html.dark .hover\\:text-emerald-600:hover { color: rgb(var(--ac-400)); }
html.dark .text-emerald-700, html.dark .text-emerald-800 { color: rgb(var(--ac-300)); }
html.dark .text-emerald-800\\/60 { color: rgb(var(--ac-300) / 0.6); }

/* Viền */
html.dark .border-slate-100 { border-color: #273449; }
html.dark .border-slate-200 { border-color: #334155; }

/* Các thông báo màu đỏ / vàng / xanh trời */
html.dark .bg-rose-50, html.dark .hover\\:bg-rose-50:hover { background-color: rgba(244, 63, 94, 0.12); }
html.dark .bg-rose-100 { background-color: rgba(244, 63, 94, 0.18); }
html.dark .border-rose-200 { border-color: rgba(244, 63, 94, 0.35); }
html.dark .text-rose-800, html.dark .text-rose-700 { color: #fda4af; }
html.dark .text-rose-600, html.dark .text-rose-500,
html.dark .hover\\:text-rose-600:hover, html.dark .hover\\:text-rose-500:hover { color: #fb7185; }
html.dark .bg-amber-50 { background-color: rgba(245, 158, 11, 0.12); }
html.dark .bg-amber-100 { background-color: rgba(245, 158, 11, 0.18); }
html.dark .border-amber-200 { border-color: rgba(245, 158, 11, 0.35); }
html.dark .text-amber-800, html.dark .text-amber-700 { color: #fcd34d; }
html.dark .bg-sky-100 { background-color: rgba(14, 165, 233, 0.18); }
html.dark .border-sky-200 { border-color: rgba(14, 165, 233, 0.35); }
html.dark .text-sky-800 { color: #7dd3fc; }
`;

// Script khởi tạo chạy ở trình duyệt (ES5). __CFG__ được thay bằng JSON cấu hình.
const BOOT_JS = `
(function () {
    var C = __CFG__;
    var SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
    var root = document.documentElement;
    var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    var cur = null;

    function rgb(hex) {
        var n = parseInt(hex.slice(1), 16);
        return ((n >> 16) & 255) + ' ' + ((n >> 8) & 255) + ' ' + (n & 255);
    }
    function clean(o) {
        o = o || {};
        return {
            mode: ['light', 'dark', 'system'].indexOf(o.mode) > -1 ? o.mode : 'light',
            accent: C.palettes.hasOwnProperty(o.accent) ? o.accent : 'emerald',
            size: C.sizes.hasOwnProperty(o.size) ? o.size : 'medium'
        };
    }
    function apply(t) {
        t = clean(t);
        cur = t;
        var dark = t.mode === 'dark' || (t.mode === 'system' && !!mq && mq.matches);
        var p = C.palettes[t.accent];
        var v = {};
        for (var i = 0; i < SHADES.length; i++) v[SHADES[i]] = rgb(p[i]);
        // Chế độ tối: các tông nhạt (50/100/200) chuyển sang tông tối cùng màu
        if (dark) { v[50] = rgb(p[10]); v[100] = rgb(p[9]); v[200] = rgb(p[8]); }
        for (var j = 0; j < SHADES.length; j++) root.style.setProperty('--ac-' + SHADES[j], v[SHADES[j]]);
        if (dark) root.classList.add('dark'); else root.classList.remove('dark');
        root.style.fontSize = C.sizes[t.size] + 'px';
        return t;
    }
    function remember(t) {
        try { localStorage.setItem('gc_theme', JSON.stringify(t)); } catch (e) {}
    }
    function initial() {
        if (C.server) return C.server; // đã đăng nhập: lấy theo tài khoản (đồng bộ mọi thiết bị)
        try {
            var raw = JSON.parse(localStorage.getItem('gc_theme') || 'null');
            if (raw) return raw;
        } catch (e) {}
        return C.defaults;
    }

    var t0 = apply(initial());
    if (C.server) remember(t0); // lưu bản sao để trang đăng nhập dùng đúng giao diện

    if (mq) {
        var onChange = function () { if (cur && cur.mode === 'system') apply(cur); };
        if (mq.addEventListener) mq.addEventListener('change', onChange);
        else if (mq.addListener) mq.addListener(onChange);
    }

    // Xem trước tức thì ở trang Cài đặt (chưa lưu vào tài khoản)
    window.GreenTheme = {
        apply: apply,
        current: function () { return cur; }
    };
})();
`;

// JSON an toàn khi nhúng vào <script>
function safeJson(obj) {
    return JSON.stringify(obj)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

// Trả về HTML cần chèn vào <head>, ngay sau thẻ script của Tailwind CDN.
// user = req.user (đã đăng nhập) hoặc null (trang đăng nhập).
function themeHead(user) {
    const server = user
        ? sanitize({ mode: user.theme_mode, accent: user.accent_color, size: user.font_size })
        : null;

    const cfg = { palettes: PALETTES, sizes: SIZES, defaults: DEFAULTS, server };
    const colorMap = SHADES
        .map(s => `${s}: 'rgb(var(--ac-${s}) / <alpha-value>)'`)
        .join(', ');

    return `
    <script>tailwind.config = { theme: { extend: { colors: { emerald: { ${colorMap} } } } } };</script>
    <style id="gc-theme-css">${DARK_CSS}</style>
    <script>${BOOT_JS.replace('__CFG__', () => safeJson(cfg))}</script>`;
}

module.exports = { PALETTES, ACCENT_LABELS, MODES, SIZES, DEFAULTS, SHADES, sanitize, themeHead };
