// ============================================================
// profile.js - Hồ sơ cá nhân, đổi mật khẩu, giao diện
//   POST /settings/profile     Sửa tên, bio, trạng thái, avatar
//   POST /settings/password    Đổi mật khẩu (cũ / mới / xác nhận)
//   POST /settings/appearance  Lưu chế độ sáng-tối, màu chủ đạo, cỡ chữ
// Dùng trong settings.js:  const profileUi = require('./profile')(app, db, { q, esc });
//   profileUi.renderSections(user)  -> HTML 3 khối hiển thị ở trang /settings
// ============================================================

const { PALETTES, ACCENT_LABELS, SIZES, sanitize } = require('./theme');

const NAME_MAX = 100;
const BIO_MAX = 255;
const STATUS_MAX = 50;
const AVATAR_MAX = 500;
const PASSWORD_MIN = 6;
const PASSWORD_MAX = 100;

module.exports = function (app, db, helpers) {
    const { q, esc } = helpers;

    // ---------- Tiện ích ----------
    // Chỉ nhận chuỗi (urlencoded có thể gửi mảng/đối tượng nếu bị chèn "a[]=...")
    const str = (v) => (typeof v === 'string' ? v : '');

    // Cắt theo ký tự (không cắt đôi emoji), khớp với VARCHAR(n) của MySQL utf8mb4
    const clip = (s, n) => Array.from(s).slice(0, n).join('');

    const defaultAvatar = (email) =>
        'https://api.dicebear.com/7.x/notionists/svg?seed=' + encodeURIComponent(String(email || '').toLowerCase());

    const back = (res, notice) => res.redirect('/settings?notice=' + notice);

    // ============================================================
    // ROUTES
    // ============================================================

    // ---------- Hồ sơ cá nhân ----------
    app.post('/settings/profile', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        const b = req.body || {};

        const fullName = clip(str(b.full_name).trim().replace(/\s+/g, ' '), NAME_MAX);
        if (!fullName) return back(res, 'profile_name_required');

        const bio = clip(str(b.bio).trim(), BIO_MAX);
        const status = clip(str(b.status).trim(), STATUS_MAX) || 'Online';

        let avatar = str(b.avatar_url).trim();
        if (avatar) {
            if (!/^https?:\/\/\S+$/i.test(avatar)) return back(res, 'invalid_url');
            if (Array.from(avatar).length > AVATAR_MAX) return back(res, 'avatar_too_long');
        } else {
            // Để trống = quay về avatar tự động theo email (giống lúc đăng ký)
            avatar = defaultAvatar(req.user.email);
        }

        try {
            await q('UPDATE users SET full_name = ?, bio = ?, status = ?, avatar_url = ? WHERE id = ?',
                [fullName, bio, status, avatar, req.user.id]);
        } catch (e) {
            console.error(e);
            return res.redirect('/settings');
        }
        back(res, 'profile_saved');
    });

    // ---------- Đổi mật khẩu ----------
    app.post('/settings/password', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        const b = req.body || {};
        const current = str(b.current_password);
        const next = str(b.new_password);
        const confirm = str(b.confirm_password);

        if (!current || !next || !confirm) return back(res, 'pw_missing');

        try {
            // req.user không chứa mật khẩu nên phải truy vấn riêng
            const rows = await q('SELECT password FROM users WHERE id = ?', [req.user.id]);
            if (!rows.length || rows[0].password !== current) return back(res, 'pw_wrong');

            if (next.length < PASSWORD_MIN || next.length > PASSWORD_MAX) return back(res, 'pw_short');
            if (next !== confirm) return back(res, 'pw_mismatch');
            if (next === current) return back(res, 'pw_same');

            // "AND password = ?" tránh ghi đè nếu mật khẩu vừa bị đổi ở nơi khác
            const r = await q('UPDATE users SET password = ? WHERE id = ? AND password = ?',
                [next, req.user.id, current]);
            if (!r.affectedRows) return back(res, 'pw_wrong');
        } catch (e) {
            console.error(e);
            return res.redirect('/settings');
        }
        back(res, 'pw_changed');
    });

    // ---------- Giao diện ----------
    app.post('/settings/appearance', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        const b = req.body || {};
        const t = sanitize({ mode: str(b.theme_mode), accent: str(b.accent_color), size: str(b.font_size) });
        try {
            await q('UPDATE users SET theme_mode = ?, accent_color = ?, font_size = ? WHERE id = ?',
                [t.mode, t.accent, t.size, req.user.id]);
        } catch (e) {
            console.error(e);
            return res.redirect('/settings');
        }
        back(res, 'appearance_saved');
    });

    // ============================================================
    // GIAO DIỆN TRANG /settings
    // ============================================================
    const card = 'bg-white p-6 rounded-2xl border border-emerald-100 shadow-sm';
    const h3 = 'text-sm font-bold text-emerald-800 uppercase tracking-wider mb-1';
    const label = 'block text-xs font-semibold text-slate-600 mb-1';
    const input = 'w-full text-sm px-3.5 py-2.5 bg-emerald-50/40 border border-emerald-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900';
    const btn = 'bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm px-6 py-2.5 rounded-xl transition-colors shadow-sm cursor-pointer';

    function renderProfile(u) {
        const statusPresets = ['Online', 'Bận', 'Đang học', 'Đang làm việc', 'Vắng mặt', 'Sẵn sàng trò chuyện'];
        return `
            <form method="POST" action="/settings/profile" class="${card} space-y-4">
                <h3 class="${h3}">👤 Hồ sơ cá nhân</h3>

                <div class="flex items-center gap-4">
                    <img id="pf-avatar-img" src="${esc(u.avatar_url)}" class="w-20 h-20 rounded-full object-cover ring-2 ring-emerald-600 bg-emerald-100 flex-shrink-0">
                    <div class="flex-1 min-w-0 space-y-2">
                        <label class="${label}" for="pf-avatar">Link ảnh đại diện (để trống = avatar tự động theo email)</label>
                        <input id="pf-avatar" type="url" name="avatar_url" value="${esc(u.avatar_url)}" maxlength="${AVATAR_MAX}" placeholder="https://..."
                            oninput="gcPreviewAvatar()" class="${input}">
                        <button type="button" onclick="gcRandomAvatar()"
                            class="text-xs font-semibold text-emerald-700 hover:bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg cursor-pointer">🎲 Tạo avatar ngẫu nhiên</button>
                    </div>
                </div>

                <div>
                    <label class="${label}">Gmail (không thể đổi)</label>
                    <input type="text" value="${esc(u.email)}" disabled class="${input} opacity-60 cursor-not-allowed">
                </div>

                <div>
                    <label class="${label}" for="pf-name">Tên hiển thị</label>
                    <input id="pf-name" type="text" name="full_name" value="${esc(u.full_name)}" required maxlength="${NAME_MAX}" class="${input}">
                </div>

                <div>
                    <label class="${label}" for="pf-status">Trạng thái</label>
                    <input id="pf-status" type="text" name="status" value="${esc(u.status)}" maxlength="${STATUS_MAX}" list="pf-status-list" class="${input}">
                    <datalist id="pf-status-list">${statusPresets.map(s => `<option value="${esc(s)}"></option>`).join('')}</datalist>
                </div>

                <div>
                    <label class="${label}" for="pf-bio">Giới thiệu (bio)</label>
                    <textarea id="pf-bio" name="bio" rows="3" maxlength="${BIO_MAX}" class="${input} resize-none">${esc(u.bio)}</textarea>
                </div>

                <button type="submit" class="${btn}">Lưu hồ sơ</button>
            </form>

            <script>
                function gcPreviewAvatar() {
                    var v = document.getElementById('pf-avatar').value.trim();
                    if (/^https?:\\/\\//i.test(v)) document.getElementById('pf-avatar-img').src = v;
                }
                function gcRandomAvatar() {
                    var seed = Math.random().toString(36).slice(2, 10);
                    document.getElementById('pf-avatar').value = 'https://api.dicebear.com/7.x/notionists/svg?seed=' + seed;
                    gcPreviewAvatar();
                }
            </script>`;
    }

    function renderAppearance(u) {
        // LƯU Ý: các ô radio dùng "sr-only" (position:absolute). Nếu label cha KHÔNG có "relative"
        // thì ô radio nằm ngoài vùng cuộn của trang, khi bấm trình duyệt sẽ cuộn cả <body> lên
        // để lộ ô đó -> toàn bộ giao diện bị đẩy lên. Vì vậy mọi label chứa sr-only phải có "relative".
        const t = sanitize({ mode: u.theme_mode, accent: u.accent_color, size: u.font_size });

        const modes = [['light', '☀️', 'Sáng'], ['dark', '🌙', 'Tối'], ['system', '💻', 'Theo hệ thống']];
        const sizeLabels = { small: 'Nhỏ', medium: 'Vừa', large: 'Lớn', xlarge: 'Rất lớn' };

        const modeHtml = modes.map(([v, icon, text]) => `
            <label class="cursor-pointer relative">
                <input type="radio" name="theme_mode" value="${v}" ${t.mode === v ? 'checked' : ''} onchange="gcPreviewTheme()" class="peer sr-only">
                <div class="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 peer-checked:border-emerald-600 peer-checked:ring-2 peer-checked:ring-emerald-600 transition-all">${icon} ${text}</div>
            </label>`).join('');

        const accentHtml = Object.keys(PALETTES).map(k => `
            <label class="cursor-pointer text-center relative" title="${esc(ACCENT_LABELS[k])}">
                <input type="radio" name="accent_color" value="${k}" ${t.accent === k ? 'checked' : ''} onchange="gcPreviewTheme()" class="peer sr-only">
                <div class="w-10 h-10 rounded-full border-2 border-white shadow-sm ring-2 ring-transparent peer-checked:ring-slate-500 transition-all" style="background:${PALETTES[k][6]}"></div>
                <span class="text-[10px] text-slate-500 block mt-1">${esc(ACCENT_LABELS[k])}</span>
            </label>`).join('');

        const sizeHtml = Object.keys(SIZES).map(k => `
            <label class="cursor-pointer relative">
                <input type="radio" name="font_size" value="${k}" ${t.size === k ? 'checked' : ''} onchange="gcPreviewTheme()" class="peer sr-only">
                <div class="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 peer-checked:border-emerald-600 peer-checked:ring-2 peer-checked:ring-emerald-600 transition-all text-center">
                    <span style="font-size:${SIZES[k]}px">Aa</span>
                    <span class="text-[10px] block text-slate-500">${sizeLabels[k]}</span>
                </div>
            </label>`).join('');

        return `
            <form id="appearance-form" method="POST" action="/settings/appearance" class="${card} space-y-5">
                <div>
                    <h3 class="${h3}">🎨 Giao diện</h3>
                    <p class="text-xs text-slate-500">Thay đổi được xem trước ngay. Bấm "Lưu giao diện" để giữ lại cho tài khoản của bạn.</p>
                </div>

                <div>
                    <div class="${label}">Chế độ hiển thị</div>
                    <div class="flex flex-wrap gap-2">${modeHtml}</div>
                </div>

                <div>
                    <div class="${label}">Màu chủ đạo</div>
                    <div class="flex flex-wrap gap-4">${accentHtml}</div>
                </div>

                <div>
                    <div class="${label}">Cỡ chữ</div>
                    <div class="flex flex-wrap gap-2">${sizeHtml}</div>
                </div>

                <button type="submit" class="${btn}">Lưu giao diện</button>
            </form>

            <script>
                function gcPreviewTheme() {
                    var f = document.getElementById('appearance-form');
                    function val(name) { var el = f.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : undefined; }
                    if (window.GreenTheme) window.GreenTheme.apply({ mode: val('theme_mode'), accent: val('accent_color'), size: val('font_size') });
                }
            </script>`;
    }

    function renderPassword() {
        return `
            <form method="POST" action="/settings/password" class="${card} space-y-4"
                  onsubmit="return gcCheckPassword(this)">
                <h3 class="${h3}">🔑 Đổi mật khẩu</h3>

                <div>
                    <label class="${label}" for="pw-current">Mật khẩu hiện tại</label>
                    <input id="pw-current" type="password" name="current_password" required autocomplete="current-password" class="${input}">
                </div>
                <div>
                    <label class="${label}" for="pw-new">Mật khẩu mới (${PASSWORD_MIN} - ${PASSWORD_MAX} ký tự)</label>
                    <input id="pw-new" type="password" name="new_password" required minlength="${PASSWORD_MIN}" maxlength="${PASSWORD_MAX}" autocomplete="new-password" class="${input}">
                </div>
                <div>
                    <label class="${label}" for="pw-confirm">Nhập lại mật khẩu mới</label>
                    <input id="pw-confirm" type="password" name="confirm_password" required minlength="${PASSWORD_MIN}" maxlength="${PASSWORD_MAX}" autocomplete="new-password" class="${input}">
                </div>

                <label class="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input type="checkbox" onchange="gcTogglePassword(this.checked)" class="rounded text-emerald-600 focus:ring-emerald-500">
                    Hiện mật khẩu
                </label>

                <button type="submit" class="${btn}">Đổi mật khẩu</button>
            </form>

            <script>
                function gcTogglePassword(show) {
                    ['pw-current', 'pw-new', 'pw-confirm'].forEach(function (id) {
                        document.getElementById(id).type = show ? 'text' : 'password';
                    });
                }
                function gcCheckPassword(form) {
                    if (form.new_password.value !== form.confirm_password.value) {
                        alert('Mật khẩu mới và phần nhập lại chưa khớp nhau.');
                        return false;
                    }
                    return true;
                }
            </script>`;
    }

    return {
        renderSections: (u) => renderProfile(u) + renderAppearance(u) + renderPassword()
    };
};
