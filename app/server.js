const express = require('express');
const mysql = require('mysql2');
const os = require('os');

const app = express();
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Kết nối MySQL pool với charset utf8mb4
const db = mysql.createPool({
    connectionLimit: 10,
    host: process.env.DB_HOST || 'db',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'secret123',
    database: process.env.DB_NAME || 'devops_db',
    charset: 'utf8mb4'
});

const APP_VERSION = "v1.0.0";

// Helper: Phân tích cookie
function parseCookies(req) {
    const list = {};
    const rc = req.headers.cookie;
    if (rc) {
        rc.split(';').forEach(cookie => {
            const parts = cookie.split('=');
            if (parts.length >= 2) {
                list[parts[0].trim()] = decodeURIComponent(parts.slice(1).join('=').trim());
            }
        });
    }
    return list;
}

// Middleware: Xác thực người dùng
function authMiddleware(req, res, next) {
    const cookies = parseCookies(req);
    const userId = cookies.greenchat_uid;
    if (!userId) {
        req.user = null;
        return next();
    }
    db.query('SELECT id, email, full_name, avatar_url, bio, status, sound_enabled, title_badge, enter_to_send, show_online, show_seen, who_can_message, who_can_add_friend, theme_mode, accent_color, font_size FROM users WHERE id = ?', [userId], (err, results) => {
        if (!err && results.length > 0) {
            req.user = results[0];
            // Cập nhật "lần hoạt động cuối" (tối đa 10 giây/lần) để hiện trạng thái Đang hoạt động
            db.query('UPDATE users SET last_seen = NOW() WHERE id = ? AND (last_seen IS NULL OR last_seen < NOW() - INTERVAL 10 SECOND)', [results[0].id], () => {});
        } else {
            req.user = null;
        }
        next();
    });
}

app.use(authMiddleware);

// Các tính năng mở rộng: cài đặt, chặn, quyền riêng tư, quản lý nhóm, tin chưa đọc...
const { runMigrations } = require('./migrations');
const features = require('./settings')(app, db, { APP_VERSION });
const { esc } = features;

// ==================== AUTHENTICATION (GMAIL) ====================

app.get('/login', (req, res) => {
    if (req.user) return res.redirect('/');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');

    const errorMsg = req.query.error ? decodeURIComponent(req.query.error) : '';
    const successMsg = req.query.success ? decodeURIComponent(req.query.success) : '';

    res.send(`
        <!DOCTYPE html>
        <html lang="vi">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>GreenChat - Đăng nhập tài khoản</title>
            <script src="https://cdn.tailwindcss.com"></script>
            ${features.themeHead(null)}
            <link href="https://fonts.googleapis.com/css2?family=Segoe+UI:wght@400;600;700&display=swap" rel="stylesheet">
            <style>
                body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; background-color: #ecfdf5; }
            </style>
        </head>
        <body class="min-h-screen flex items-center justify-center p-4">
            <div class="max-w-md w-full bg-white rounded-2xl shadow-xl border border-emerald-100 p-8 space-y-6">
                
                <div class="text-center space-y-2">
                    <div class="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-emerald-600 text-white font-bold text-3xl shadow-lg shadow-emerald-600/30">
                        🌿
                    </div>
                    <h2 class="text-2xl font-bold text-slate-800">GreenChat</h2>
                    <p class="text-xs text-emerald-700 font-medium">Hệ thống nhắn tin & kết bạn qua Gmail</p>
                </div>

                ${errorMsg ? `<div class="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl">${errorMsg}</div>` : ''}
                ${successMsg ? `<div class="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl">${successMsg}</div>` : ''}

                <div class="flex border-b border-emerald-100 text-sm font-semibold">
                    <button id="tab-login-btn" onclick="showTab('login')" class="flex-1 pb-3 text-emerald-600 border-b-2 border-emerald-600 transition-colors">
                        Đăng nhập
                    </button>
                    <button id="tab-register-btn" onclick="showTab('register')" class="flex-1 pb-3 text-slate-400 hover:text-slate-700 transition-colors">
                        Đăng ký Gmail
                    </button>
                </div>

                <!-- Form Đăng nhập -->
                <form id="form-login" method="POST" action="/login" class="space-y-4">
                    <div>
                        <label class="block text-xs font-semibold text-slate-600 mb-1">Địa chỉ Gmail</label>
                        <input type="email" name="email" placeholder="example@gmail.com" required
                            class="w-full px-3.5 py-2.5 bg-emerald-50/40 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all">
                    </div>

                    <div>
                        <label class="block text-xs font-semibold text-slate-600 mb-1">Mật khẩu</label>
                        <input type="password" name="password" placeholder="Nhập mật khẩu" required
                            class="w-full px-3.5 py-2.5 bg-emerald-50/40 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all">
                    </div>

                    <button type="submit" 
                        class="w-full bg-purple-600 hover:bg-purple-700 text-white font-bold py-2.5 rounded-xl text-sm transition-all shadow-md shadow-emerald-600/20">
                        Đăng nhập ngay
                    </button>
                </form>

                <!-- Form Đăng ký -->
                <form id="form-register" method="POST" action="/register" class="space-y-3.5 hidden">
                    <div>
                        <label class="block text-xs font-semibold text-slate-600 mb-1">Họ và tên của bạn</label>
                        <input type="text" name="full_name" placeholder="Nguyễn Văn A" required
                            class="w-full px-3.5 py-2 bg-emerald-50/40 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white">
                    </div>

                    <div>
                        <label class="block text-xs font-semibold text-slate-600 mb-1">Gmail cá nhân</label>
                        <input type="email" name="email" placeholder="tentaikhoan@gmail.com" required
                            class="w-full px-3.5 py-2 bg-emerald-50/40 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white">
                    </div>

                    <div>
                        <label class="block text-xs font-semibold text-slate-600 mb-1">Mật khẩu</label>
                        <input type="password" name="password" placeholder="Tạo mật khẩu" required
                            class="w-full px-3.5 py-2 bg-emerald-50/40 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white">
                    </div>

                    <button type="submit" 
                        class="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-2.5 rounded-xl text-sm transition-all shadow-md">
                        Tạo tài khoản GreenChat
                    </button>
                </form>

                <div class="text-center text-xs text-slate-400">
                    Ứng dụng vận hành trên Docker Ubuntu • MySQL
                </div>

            </div>

            <script>
                function showTab(tab) {
                    const formLogin = document.getElementById('form-login');
                    const formRegister = document.getElementById('form-register');
                    const btnLogin = document.getElementById('tab-login-btn');
                    const btnRegister = document.getElementById('tab-register-btn');

                    if (tab === 'login') {
                        formLogin.classList.remove('hidden');
                        formRegister.classList.add('hidden');
                        btnLogin.className = 'flex-1 pb-3 text-emerald-600 border-b-2 border-emerald-600';
                        btnRegister.className = 'flex-1 pb-3 text-slate-400 hover:text-slate-700';
                    } else {
                        formLogin.classList.add('hidden');
                        formRegister.classList.remove('hidden');
                        btnRegister.className = 'flex-1 pb-3 text-emerald-600 border-b-2 border-emerald-600';
                        btnLogin.className = 'flex-1 pb-3 text-slate-400 hover:text-slate-700';
                    }
                }
            </script>
        </body>
        </html>
    `);
});

app.post('/login', (req, res) => {
    const { email, password } = req.body;
    db.query('SELECT * FROM users WHERE email = ? AND password = ?', [email.trim().toLowerCase(), password], (err, results) => {
        if (err || results.length === 0) {
            return res.redirect('/login?error=' + encodeURIComponent('Địa chỉ Gmail hoặc mật khẩu không chính xác!'));
        }
        res.setHeader('Set-Cookie', `greenchat_uid=${results[0].id}; Path=/; HttpOnly`);
        res.redirect('/');
    });
});

app.post('/register', (req, res) => {
    const { full_name, email, password } = req.body;
    const cleanEmail = email.trim().toLowerCase();
    const avatar = `https://api.dicebear.com/7.x/notionists/svg?seed=${encodeURIComponent(cleanEmail)}`;

    db.query(
        'INSERT INTO users (full_name, email, password, avatar_url) VALUES (?, ?, ?, ?)',
        [full_name, cleanEmail, password, avatar],
        (err, result) => {
            if (err) {
                return res.redirect('/login?error=' + encodeURIComponent('Gmail này đã được đăng ký, vui lòng dùng Gmail khác!'));
            }
            res.setHeader('Set-Cookie', `greenchat_uid=${result.insertId}; Path=/; HttpOnly`);
            res.redirect('/');
        }
    );
});

app.get('/logout', (req, res) => {
    res.setHeader('Set-Cookie', 'greenchat_uid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    res.redirect('/login');
});

// ==================== BACKEND ROUTE: TRANG BẠN BÈ VÀ KẾT BẠN ====================

app.get('/friends', async (req, res) => {
    if (!req.user) return res.redirect('/login');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');

    const searchQuery = (req.query.search || '').trim();
    const alertMsg = req.query.msg || '';
    const uid = req.user.id;

    // 1. Danh sách bạn bè đã kết bạn chính thức (status = 'accepted')
    const friendsSql = `
        SELECT u.id, u.email, u.full_name, u.avatar_url, u.status
        FROM friendships f
        JOIN users u ON f.friend_id = u.id
        WHERE f.user_id = ? AND f.status = 'accepted'
        ORDER BY u.full_name ASC
    `;

    // 2. Lời mời kết bạn người khác gửi đến mình (status = 'pending')
    const incomingSql = `
        SELECT u.id, u.email, u.full_name, u.avatar_url, f.created_at
        FROM friendships f
        JOIN users u ON f.user_id = u.id
        WHERE f.friend_id = ? AND f.status = 'pending'
          AND NOT EXISTS (SELECT 1 FROM blocks b
                          WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
                             OR (b.blocker_id = u.id AND b.blocked_id = ?))
        ORDER BY f.created_at DESC
    `;

    // 3. Lời mời kết bạn mình đã gửi đi, đang chờ đối phương chấp nhận
    const outgoingSql = `
        SELECT u.id, u.email, u.full_name, u.avatar_url, f.created_at
        FROM friendships f
        JOIN users u ON f.friend_id = u.id
        WHERE f.user_id = ? AND f.status = 'pending'
          AND NOT EXISTS (SELECT 1 FROM blocks b
                          WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
                             OR (b.blocker_id = u.id AND b.blocked_id = ?))
        ORDER BY f.created_at DESC
    `;

    try {
        const [friends, incomingRequests, outgoingRequests] = await Promise.all([
            features.q(friendsSql, [uid]),
            features.q(incomingSql, [uid, uid, uid]),
            features.q(outgoingSql, [uid, uid, uid])
        ]);

        let searchResults = null;
        if (searchQuery) {
            const searchSql = `
                SELECT u.id, u.email, u.full_name, u.avatar_url, u.who_can_add_friend, u.who_can_message,
                       IF(f_out.status = 'accepted' OR f_in.status = 'accepted', 1, 0) AS is_friend,
                       IF(f_out.status = 'pending', 1, 0) AS is_pending_out,
                       IF(f_in.status = 'pending', 1, 0) AS is_pending_in,
                       IF(bk.id IS NOT NULL, 1, 0) AS is_blocked
                FROM users u
                LEFT JOIN friendships f_out ON (f_out.user_id = ? AND f_out.friend_id = u.id)
                LEFT JOIN friendships f_in ON (f_in.user_id = u.id AND f_in.friend_id = ?)
                LEFT JOIN blocks bk ON (bk.blocker_id = ? AND bk.blocked_id = u.id)
                WHERE (u.email LIKE ? OR u.full_name LIKE ?) AND u.id != ?
                  AND NOT EXISTS (SELECT 1 FROM blocks bb WHERE bb.blocker_id = u.id AND bb.blocked_id = ?)
                LIMIT 10
            `;
            const likeTerm = `%${searchQuery}%`;
            searchResults = await features.q(searchSql, [uid, uid, uid, likeTerm, likeTerm, uid, uid]);
        }

        const pendingCount = incomingRequests.length;

        res.send(`
            <!DOCTYPE html>
            <html lang="vi">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>GreenChat - Quản lý Bạn bè & Kết bạn</title>
                <script src="https://cdn.tailwindcss.com"></script>
                ${features.themeHead(req.user)}
                <link href="https://fonts.googleapis.com/css2?family=Segoe+UI:wght@400;600;700&display=swap" rel="stylesheet">
                <style>
                    body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; background-color: #f0fdf4; }
                </style>
            </head>
            <body class="h-screen flex overflow-hidden">

                <!-- CỘT THANH ĐIỀU HƯỚNG BÊN TRÁI -->
                <nav class="w-16 bg-emerald-700 flex flex-col items-center py-4 justify-between flex-shrink-0 z-30 shadow-md">
                    <div class="flex flex-col items-center gap-5 w-full">
                        <a href="/" class="w-11 h-11 rounded-2xl bg-white text-emerald-700 flex items-center justify-center font-bold text-2xl shadow-sm cursor-pointer" title="GreenChat">
                            🌿
                        </a>
                        <a href="/" class="w-11 h-11 rounded-xl hover:bg-white/10 text-white/80 flex flex-col items-center justify-center text-sm transition-all" title="Tin nhắn">
                            <span class="text-lg">💬</span>
                            <span class="text-[9px] font-semibold">Chat</span>
                        </a>
                        <a href="/friends" class="relative w-11 h-11 rounded-xl bg-white/20 text-white flex flex-col items-center justify-center text-sm transition-all" title="Bạn bè">
                            <span class="text-lg">👥</span>
                            <span class="text-[9px] font-semibold">Bạn bè</span>
                            <span id="nav-friends-badge" class="${pendingCount > 0 ? '' : 'hidden'} absolute -top-1 -right-1 bg-rose-500 text-white text-[9px] font-bold min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center shadow-xs">${pendingCount > 99 ? '99+' : pendingCount}</span>
                        </a>
                        <a href="/settings" class="w-11 h-11 rounded-xl hover:bg-white/10 text-white/80 flex flex-col items-center justify-center text-sm transition-all" title="Cài đặt">
                            <span class="text-lg">⚙️</span>
                            <span class="text-[9px] font-semibold">Cài đặt</span>
                        </a>
                    </div>

                    <div class="flex flex-col items-center gap-4">
                        <span class="text-[9px] bg-white/20 text-white px-1.5 py-0.5 rounded font-mono">${APP_VERSION}</span>
                        <a href="/logout" title="Đăng xuất" class="text-white/80 hover:text-white p-2 text-lg">
                            🚪
                        </a>
                    </div>
                </nav>

                <!-- TOÀN BỘ NỘI DUNG TRANG BẠN BÈ -->
                <div class="flex-1 flex flex-col overflow-y-auto">
                    <div class="max-w-4xl w-full mx-auto p-6 space-y-6">

                        <!-- Header thông tin -->
                        <div class="bg-white p-5 rounded-2xl border border-emerald-100 shadow-xs flex items-center justify-between">
                            <div class="flex items-center gap-3">
                                <img src="${esc(req.user.avatar_url)}" class="w-12 h-12 rounded-full object-cover ring-2 ring-emerald-600">
                                <div>
                                    <h2 class="text-xl font-bold text-slate-800">Quản lý Bạn bè & Thêm bạn qua Gmail</h2>
                                    <p class="text-xs text-slate-500">Đang đăng nhập: <b>${esc(req.user.full_name)}</b> (${esc(req.user.email)})</p>
                                </div>
                            </div>
                            <a href="/" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition-colors shadow-sm flex items-center gap-1.5">
                                💬 Mở khung Chat
                            </a>
                        </div>

                        <div id="live-req-alert" class="hidden p-4 bg-sky-100 border border-sky-200 text-sky-800 font-bold text-xs rounded-xl shadow-xs flex items-center justify-between">
                            <span>📩 Bạn vừa nhận được lời mời kết bạn mới!</span>
                            <a href="/friends" class="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs">Tải lại ngay</a>
                        </div>

                        ${alertMsg === 'request_sent' ? `
                            <div class="p-4 bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold text-xs rounded-xl shadow-xs">
                                ✓ Đã gửi lời mời kết bạn! Hãy chờ người dùng này chấp nhận để trở thành bạn bè.
                            </div>
                        ` : ''}

                        ${(alertMsg === 'accepted' || alertMsg === 'added') ? `
                            <div class="p-4 bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold text-xs rounded-xl shadow-xs">
                                ✓ Đã chấp nhận lời mời kết bạn! Hai bạn hiện đã là bạn bè và có thể nhắn tin ngay.
                            </div>
                        ` : ''}

                        ${alertMsg === 'declined' ? `
                            <div class="p-4 bg-amber-100 border border-amber-200 text-amber-800 font-bold text-xs rounded-xl shadow-xs">
                                ✓ Đã từ chối lời mời kết bạn.
                            </div>
                        ` : ''}

                        ${alertMsg === 'canceled' ? `
                            <div class="p-4 bg-amber-100 border border-amber-200 text-amber-800 font-bold text-xs rounded-xl shadow-xs">
                                ✓ Đã thu hồi lời mời kết bạn.
                            </div>
                        ` : ''}

                        ${alertMsg === 'already_friends' ? `
                            <div class="p-4 bg-sky-100 border border-sky-200 text-sky-800 font-bold text-xs rounded-xl shadow-xs">
                                Hai bạn đã là bạn bè từ trước.
                            </div>
                        ` : ''}

                        ${alertMsg === 'removed' ? `
                            <div class="p-4 bg-amber-100 border border-amber-200 text-amber-800 font-bold text-xs rounded-xl shadow-xs">
                                ✓ Đã hủy kết bạn thành công.
                            </div>
                        ` : ''}

                        ${alertMsg === 'blocked' ? `
                            <div class="p-4 bg-amber-100 border border-amber-200 text-amber-800 font-bold text-xs rounded-xl shadow-xs">
                                🚫 Đã chặn người dùng này (đồng thời hủy kết bạn).
                            </div>
                        ` : ''}

                        ${alertMsg === 'unblocked' ? `
                            <div class="p-4 bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold text-xs rounded-xl shadow-xs">
                                ✓ Đã bỏ chặn người dùng này.
                            </div>
                        ` : ''}

                        ${alertMsg === 'cannot_add' ? `
                            <div class="p-4 bg-rose-100 border border-rose-200 text-rose-800 font-bold text-xs rounded-xl shadow-xs">
                                Không thể kết bạn với người này (bị chặn hoặc người này không nhận lời mời kết bạn).
                            </div>
                        ` : ''}

                        ${alertMsg === 'cannot_message' ? `
                            <div class="p-4 bg-rose-100 border border-rose-200 text-rose-800 font-bold text-xs rounded-xl shadow-xs">
                                Không thể nhắn tin cho người này (bị chặn hoặc người này chỉ nhận tin nhắn từ bạn bè).
                            </div>
                        ` : ''}

                        <!-- LỜI MỜI KẾT BẠN ĐANG CHỜ DUYỆT (NỔI BẬT KHI CÓ LỜI MỜI MỚI) -->
                        <div class="bg-white p-6 rounded-2xl border ${pendingCount > 0 ? 'border-emerald-400 ring-2 ring-emerald-500/20' : 'border-emerald-100'} shadow-sm space-y-4">
                            <div class="flex items-center justify-between border-b border-slate-100 pb-3">
                                <h3 class="text-sm font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-2">
                                    <span>📩</span> Lời mời kết bạn nhận được
                                    <span class="${pendingCount > 0 ? 'bg-rose-500 text-white' : 'bg-slate-100 text-slate-600'} text-[11px] font-bold px-2 py-0.5 rounded-full">${pendingCount}</span>
                                </h3>
                            </div>

                            ${pendingCount > 0 ? `
                                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    ${incomingRequests.map(r => `
                                        <div class="flex items-center justify-between p-3.5 bg-emerald-50/50 rounded-xl border border-emerald-200 shadow-2xs gap-2">
                                            <div class="flex items-center gap-3 min-w-0">
                                                <img src="${esc(r.avatar_url)}" class="w-11 h-11 rounded-full object-cover ring-2 ring-emerald-600 flex-shrink-0">
                                                <div class="min-w-0">
                                                    <span class="font-bold text-xs text-slate-800 block truncate">${esc(r.full_name)}</span>
                                                    <span class="text-[11px] text-slate-500 block truncate">${esc(r.email)}</span>
                                                    <span class="text-[10px] text-emerald-700 font-semibold">Muốn kết bạn với bạn</span>
                                                </div>
                                            </div>
                                            <div class="flex items-center gap-1.5 flex-shrink-0">
                                                <form method="POST" action="/friends/accept" class="m-0">
                                                    <input type="hidden" name="friend_id" value="${r.id}">
                                                    <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3 py-1.5 rounded-lg shadow-2xs transition-colors cursor-pointer">
                                                        ✓ Chấp nhận
                                                    </button>
                                                </form>
                                                <form method="POST" action="/friends/decline" class="m-0">
                                                    <input type="hidden" name="friend_id" value="${r.id}">
                                                    <button type="submit" class="bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 font-bold text-xs px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer" title="Từ chối lời mời">
                                                        ✕ Từ chối
                                                    </button>
                                                </form>
                                            </div>
                                        </div>
                                    `).join('')}
                                </div>
                            ` : `
                                <p class="text-xs text-slate-400 italic">Hiện chưa có lời mời kết bạn nào đang chờ bạn phê duyệt.</p>
                            `}
                        </div>

                        <!-- KHUNG TÌM KIẾM BẠN BÈ QUA GMAIL -->
                        <div class="bg-white p-6 rounded-2xl border border-emerald-100 shadow-sm space-y-4">
                            <h3 class="text-sm font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-2">
                                <span>🔍</span> Tìm kiếm người dùng bằng Gmail
                            </h3>

                            <form method="GET" action="/friends" class="flex gap-2">
                                <input type="text" name="search" value="${esc(searchQuery)}" 
                                    placeholder="Nhập địa chỉ Gmail cần tìm (ví dụ: nhan@gmail.com hoặc dang.2006.qt@gmail.com)..." required
                                    class="flex-1 text-sm px-4 py-3 bg-emerald-50/40 border border-emerald-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white text-slate-900 transition-all">
                                <button type="submit" 
                                    class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm px-6 py-3 rounded-xl transition-colors shadow-sm cursor-pointer">
                                    Tìm kiếm
                                </button>
                            </form>

                            <!-- KẾT QUẢ TÌM KIẾM HIỆN RA TẠI ĐÂY -->
                            <div class="pt-2">
                                ${searchQuery ? (
                                    searchResults && searchResults.length > 0 ? `
                                        <div class="space-y-3">
                                            <p class="text-xs text-slate-500 font-semibold">Kết quả tìm kiếm cho: <b>"${esc(searchQuery)}"</b> (${searchResults.length} người)</p>
                                            ${searchResults.map(u => `
                                                <div class="flex items-center justify-between p-4 bg-emerald-50/40 rounded-xl border border-emerald-200 shadow-2xs gap-2">
                                                    <div class="flex items-center gap-3.5 min-w-0">
                                                        <img src="${esc(u.avatar_url)}" class="w-12 h-12 rounded-full object-cover ring-2 ring-emerald-600 flex-shrink-0">
                                                        <div class="min-w-0">
                                                            <span class="font-bold text-sm text-slate-800 block truncate">${esc(u.full_name)}</span>
                                                            <span class="text-xs text-slate-500 block truncate">${esc(u.email)}</span>
                                                        </div>
                                                    </div>
                                                    <div class="flex items-center gap-2 flex-shrink-0">
                                                        ${u.is_blocked ? `
                                                            <span class="text-xs text-rose-700 font-bold bg-rose-100 px-3 py-1.5 rounded-xl">🚫 Đã chặn</span>
                                                            <form method="POST" action="/blocks/remove" class="m-0">
                                                                <input type="hidden" name="user_id" value="${u.id}">
                                                                <input type="hidden" name="back" value="/friends?search=${encodeURIComponent(searchQuery)}">
                                                                <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-2 rounded-xl transition-colors shadow-xs cursor-pointer">Bỏ chặn</button>
                                                            </form>
                                                        ` : `
                                                            ${u.is_friend ? `
                                                                <span class="text-xs text-emerald-700 font-bold bg-emerald-100 px-3 py-1.5 rounded-xl">
                                                                    ✓ Đã là bạn bè
                                                                </span>
                                                            ` : u.is_pending_in ? `
                                                                <form method="POST" action="/friends/accept" class="m-0">
                                                                    <input type="hidden" name="friend_id" value="${u.id}">
                                                                    <input type="hidden" name="search" value="${esc(searchQuery)}">
                                                                    <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl transition-colors shadow-xs cursor-pointer">
                                                                        ✓ Chấp nhận
                                                                    </button>
                                                                </form>
                                                                <form method="POST" action="/friends/decline" class="m-0">
                                                                    <input type="hidden" name="friend_id" value="${u.id}">
                                                                    <input type="hidden" name="search" value="${esc(searchQuery)}">
                                                                    <button type="submit" class="bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 font-bold text-xs px-3 py-2 rounded-xl transition-colors cursor-pointer">
                                                                        ✕ Từ chối
                                                                    </button>
                                                                </form>
                                                            ` : u.is_pending_out ? `
                                                                <span class="text-xs text-amber-800 font-bold bg-amber-100 px-3 py-1.5 rounded-xl">
                                                                    ⏳ Đã gửi lời mời
                                                                </span>
                                                                <form method="POST" action="/friends/cancel" class="m-0">
                                                                    <input type="hidden" name="friend_id" value="${u.id}">
                                                                    <input type="hidden" name="search" value="${esc(searchQuery)}">
                                                                    <button type="submit" class="bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 font-bold text-xs px-3 py-2 rounded-xl transition-colors cursor-pointer" title="Thu hồi lời mời kết bạn">
                                                                        Thu hồi
                                                                    </button>
                                                                </form>
                                                            ` : u.who_can_add_friend === 'nobody' ? `
                                                                <span class="text-xs text-slate-500 font-bold bg-slate-100 px-3 py-1.5 rounded-xl">Không nhận lời mời</span>
                                                            ` : `
                                                                <form method="POST" action="/friends/add" class="m-0">
                                                                    <input type="hidden" name="friend_id" value="${u.id}">
                                                                    <input type="hidden" name="search" value="${esc(searchQuery)}">
                                                                    <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-2 rounded-xl transition-colors shadow-xs cursor-pointer">
                                                                        ➕ Kết bạn
                                                                    </button>
                                                                </form>
                                                            `}

                                                            ${(u.is_friend || u.who_can_message !== 'friends') ? `
                                                                <form method="POST" action="/chat/start" class="m-0">
                                                                    <input type="hidden" name="user_id" value="${u.id}">
                                                                    <button type="submit" class="bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs px-4 py-2 rounded-xl transition-colors shadow-xs cursor-pointer">
                                                                        💬 Nhắn tin
                                                                    </button>
                                                                </form>
                                                            ` : ''}

                                                            <form method="POST" action="/blocks/add" class="m-0" onsubmit="return confirm('Chặn người này?');">
                                                                <input type="hidden" name="user_id" value="${u.id}">
                                                                <input type="hidden" name="back" value="/friends?search=${encodeURIComponent(searchQuery)}">
                                                                <button type="submit" class="text-rose-500 hover:bg-rose-50 text-xs px-2 py-2 rounded-xl font-semibold cursor-pointer" title="Chặn người này">🚫</button>
                                                            </form>
                                                        `}
                                                    </div>
                                                </div>
                                            `).join('')}
                                        </div>
                                    ` : `
                                        <div class="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800">
                                            Không tìm thấy tài khoản nào khớp với Gmail: <b>${esc(searchQuery)}</b>. Vui lòng kiểm tra lại chính tả!
                                        </div>
                                    `
                                ) : `
                                    <p class="text-xs text-slate-400 italic">Nhập Gmail vào ô trên và bấm Tìm kiếm để gửi lời mời kết bạn.</p>
                                `}
                            </div>
                        </div>

                        <!-- LỜI MỜI KẾT BẠN ĐÃ GỬI (HIỂN THỊ KHI CÓ LỜI MỜI ĐANG CHỜ) -->
                        ${outgoingRequests && outgoingRequests.length > 0 ? `
                            <div class="bg-white p-6 rounded-2xl border border-emerald-100 shadow-sm space-y-4">
                                <div class="flex items-center justify-between border-b border-slate-100 pb-3">
                                    <h3 class="text-sm font-bold text-emerald-800 uppercase tracking-wider">
                                        📤 Lời mời bạn đã gửi (${outgoingRequests.length})
                                    </h3>
                                </div>
                                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    ${outgoingRequests.map(r => `
                                        <div class="flex items-center justify-between p-3.5 bg-slate-50/70 rounded-xl border border-slate-200 gap-2">
                                            <div class="flex items-center gap-3 min-w-0">
                                                <img src="${esc(r.avatar_url)}" class="w-10 h-10 rounded-full object-cover ring-1 ring-emerald-500 flex-shrink-0">
                                                <div class="min-w-0">
                                                    <span class="font-bold text-xs text-slate-800 block truncate">${esc(r.full_name)}</span>
                                                    <span class="text-[11px] text-slate-500 block truncate">${esc(r.email)}</span>
                                                    <span class="text-[10px] text-amber-700 font-semibold">⏳ Đang chờ chấp nhận</span>
                                                </div>
                                            </div>
                                            <form method="POST" action="/friends/cancel" class="m-0 flex-shrink-0">
                                                <input type="hidden" name="friend_id" value="${r.id}">
                                                <button type="submit" class="bg-white hover:bg-rose-50 border border-slate-200 text-slate-600 hover:text-rose-600 font-bold text-xs px-3 py-1.5 rounded-lg transition-colors cursor-pointer">
                                                    Thu hồi
                                                </button>
                                            </form>
                                        </div>
                                    `).join('')}
                                </div>
                            </div>
                        ` : ''}

                        <!-- DANH SÁCH BẠN BÈ HIỆN TẠI -->
                        <div class="bg-white p-6 rounded-2xl border border-emerald-100 shadow-sm space-y-4">
                            <div class="flex items-center justify-between border-b border-slate-100 pb-3">
                                <h3 class="text-sm font-bold text-emerald-800 uppercase tracking-wider">
                                    Danh sách bạn bè đã kết bạn (${friends ? friends.length : 0})
                                </h3>
                            </div>

                            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                                ${friends && friends.length > 0 ? friends.map(f => `
                                    <div class="flex items-center justify-between p-3.5 bg-emerald-50/30 rounded-xl border border-emerald-100">
                                        <div class="flex items-center gap-3 min-w-0">
                                            <img src="${esc(f.avatar_url)}" class="w-11 h-11 rounded-full object-cover ring-2 ring-emerald-600">
                                            <div class="min-w-0">
                                                <span class="font-bold text-xs text-slate-800 block truncate">${esc(f.full_name)}</span>
                                                <span class="text-[11px] text-slate-500 block truncate">${esc(f.email)}</span>
                                            </div>
                                        </div>
                                        <div class="flex items-center gap-2">
                                            <form method="POST" action="/chat/start" class="m-0">
                                                <input type="hidden" name="user_id" value="${f.id}">
                                                <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3 py-1.5 rounded-lg shadow-2xs transition-colors cursor-pointer">
                                                    Nhắn tin
                                                </button>
                                            </form>
                                            <form method="POST" action="/friends/remove" onsubmit="return confirm('Bạn có chắc muốn hủy kết bạn?');" class="m-0">
                                                <input type="hidden" name="friend_id" value="${f.id}">
                                                <button type="submit" class="text-rose-500 hover:bg-rose-50 text-xs px-2 py-1.5 rounded-lg font-semibold cursor-pointer" title="Hủy kết bạn">
                                                    ✕
                                                </button>
                                            </form>
                                            <form method="POST" action="/blocks/add" onsubmit="return confirm('Chặn người này? Hai bạn sẽ bị hủy kết bạn và không thể nhắn tin cho nhau.');" class="m-0">
                                                <input type="hidden" name="user_id" value="${f.id}">
                                                <input type="hidden" name="back" value="/friends">
                                                <button type="submit" class="text-slate-400 hover:bg-rose-50 hover:text-rose-600 text-xs px-2 py-1.5 rounded-lg font-semibold cursor-pointer" title="Chặn người này">
                                                    🚫
                                                </button>
                                            </form>
                                        </div>
                                    </div>
                                `).join('') : `
                                    <div class="col-span-2 text-center py-8 text-slate-400 text-xs">
                                        Bạn chưa có bạn bè nào. Hãy sử dụng ô tìm kiếm ở trên để gửi lời mời kết bạn!
                                    </div>
                                `}
                            </div>
                        </div>

                    </div>
                </div>

                <script>
                    (function() {
                        var initialPending = ${pendingCount};
                        setInterval(function() {
                            fetch('/api/unread').then(function(res) {
                                var pf = parseInt(res.headers.get('X-Pending-Friends') || '0', 10);
                                var badge = document.getElementById('nav-friends-badge');
                                if (badge) {
                                    if (pf > 0) {
                                        badge.innerText = pf > 99 ? '99+' : pf;
                                        badge.classList.remove('hidden');
                                    } else {
                                        badge.classList.add('hidden');
                                    }
                                }
                                if (pf > initialPending) {
                                    var alertBox = document.getElementById('live-req-alert');
                                    if (alertBox) alertBox.classList.remove('hidden');
                                }
                            }).catch(function() {});
                        }, 4000);
                    })();
                </script>
            </body>
            </html>
        `);
    } catch (err) {
        console.error(err);
        res.status(500).send('Lỗi máy chủ, vui lòng thử lại.');
    }
});

// Helper: Tìm hoặc tạo cuộc trò chuyện 1-1
function getOrCreateDirectConversation(userId1, userId2, callback) {
    const checkSql = "SELECT c.id FROM conversations c JOIN conversation_members cm1 ON c.id = cm1.conversation_id AND cm1.user_id = ? JOIN conversation_members cm2 ON c.id = cm2.conversation_id AND cm2.user_id = ? WHERE c.type = 'direct' LIMIT 1";
    db.query(checkSql, [userId1, userId2], (err, results) => {
        if (!err && results && results.length > 0) {
            return callback(null, results[0].id);
        }
        db.query('INSERT INTO conversations (type, created_by) VALUES ("direct", ?)', [userId1], (err, convRes) => {
            if (err) return callback(err);
            const convId = convRes.insertId;
            db.query(
                'INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?), (?, ?)',
                [convId, userId1, convId, userId2],
                (err) => {
                    if (err) return callback(err);
                    callback(null, convId);
                }
            );
        });
    });
}

function friendsRedirect(search, msg) {
    const params = [];
    if (search) params.push('search=' + encodeURIComponent(search));
    if (msg) params.push('msg=' + encodeURIComponent(msg));
    return '/friends' + (params.length ? '?' + params.join('&') : '');
}

// Xử lý Gửi lời mời kết bạn (POST) — cần đối phương chấp nhận mới trở thành bạn bè
app.post('/friends/add', async (req, res) => {
    if (!req.user) return res.redirect('/login');
    const friendId = parseInt(req.body.friend_id);
    const search = (req.body.search || '').trim();
    const uid = req.user.id;

    if (!friendId || friendId === uid) {
        return res.redirect('/friends');
    }

    try {
        if (!(await features.canAddFriend(uid, friendId))) {
            return res.redirect(friendsRedirect(search, 'cannot_add'));
        }

        const existing = await features.q(
            'SELECT user_id, friend_id, status FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)',
            [uid, friendId, friendId, uid]
        );

        if (existing.some(r => r.status === 'accepted')) {
            return res.redirect(friendsRedirect(search, 'already_friends'));
        }

        // Nếu đối phương đã gửi lời mời cho mình trước đó -> tự động chấp nhận luôn
        if (existing.some(r => r.user_id === friendId && r.friend_id === uid && r.status === 'pending')) {
            await features.q("UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ?", [friendId, uid]);
            await features.q(
                "INSERT INTO friendships (user_id, friend_id, status) VALUES (?, ?, 'accepted') ON DUPLICATE KEY UPDATE status = 'accepted'",
                [uid, friendId]
            );
            return getOrCreateDirectConversation(uid, friendId, () => {
                res.redirect(friendsRedirect(search, 'accepted'));
            });
        }

        await features.q(
            "INSERT IGNORE INTO friendships (user_id, friend_id, status) VALUES (?, ?, 'pending')",
            [uid, friendId]
        );
        res.redirect(friendsRedirect(search, 'request_sent'));
    } catch (e) {
        console.error(e);
        res.redirect('/friends');
    }
});

// Xử lý Chấp nhận lời mời kết bạn (POST)
app.post('/friends/accept', async (req, res) => {
    if (!req.user) return res.redirect('/login');
    const senderId = parseInt(req.body.friend_id);
    const search = (req.body.search || '').trim();
    const uid = req.user.id;

    if (!senderId || senderId === uid) return res.redirect('/friends');

    try {
        if (await features.isBlockedEither(uid, senderId)) {
            return res.redirect(friendsRedirect(search, 'cannot_add'));
        }

        const pending = await features.q(
            "SELECT id FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'pending'",
            [senderId, uid]
        );
        if (!pending.length) {
            return res.redirect(friendsRedirect(search, ''));
        }

        await features.q("UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ?", [senderId, uid]);
        await features.q(
            "INSERT INTO friendships (user_id, friend_id, status) VALUES (?, ?, 'accepted') ON DUPLICATE KEY UPDATE status = 'accepted'",
            [uid, senderId]
        );

        getOrCreateDirectConversation(uid, senderId, () => {
            res.redirect(friendsRedirect(search, 'accepted'));
        });
    } catch (e) {
        console.error(e);
        res.redirect('/friends');
    }
});

// Xử lý Từ chối lời mời kết bạn nhận được (POST)
app.post('/friends/decline', async (req, res) => {
    if (!req.user) return res.redirect('/login');
    const senderId = parseInt(req.body.friend_id);
    const search = (req.body.search || '').trim();
    if (!senderId) return res.redirect('/friends');

    try {
        await features.q(
            "DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'pending'",
            [senderId, req.user.id]
        );
    } catch (e) {
        console.error(e);
    }
    res.redirect(friendsRedirect(search, 'declined'));
});

// Xử lý Thu hồi lời mời kết bạn mình đã gửi (POST)
app.post('/friends/cancel', async (req, res) => {
    if (!req.user) return res.redirect('/login');
    const receiverId = parseInt(req.body.friend_id);
    const search = (req.body.search || '').trim();
    if (!receiverId) return res.redirect('/friends');

    try {
        await features.q(
            "DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'pending'",
            [req.user.id, receiverId]
        );
    } catch (e) {
        console.error(e);
    }
    res.redirect(friendsRedirect(search, 'canceled'));
});

// Xử lý Hủy kết bạn (POST)
app.post('/friends/remove', (req, res) => {
    if (!req.user) return res.redirect('/login');
    const friendId = parseInt(req.body.friend_id);

    const sql = 'DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)';
    db.query(sql, [req.user.id, friendId, friendId, req.user.id], () => {
        res.redirect('/friends?msg=removed');
    });
});

// Tìm cuộc trò chuyện 1-1 đã có giữa 2 người (trả về 0 nếu chưa có)
function findDirectConversation(userId1, userId2) {
    const sql = "SELECT c.id FROM conversations c JOIN conversation_members cm1 ON c.id = cm1.conversation_id AND cm1.user_id = ? JOIN conversation_members cm2 ON c.id = cm2.conversation_id AND cm2.user_id = ? WHERE c.type = 'direct' LIMIT 1";
    return features.q(sql, [userId1, userId2]).then(rows => (rows.length ? rows[0].id : 0));
}

// Bắt đầu chat 1-1 và chuyển sang màn hình Chat
app.post('/chat/start', async (req, res) => {
    if (!req.user) return res.redirect('/login');
    const targetUserId = parseInt(req.body.user_id);
    if (!targetUserId || targetUserId === req.user.id) return res.redirect('/');

    try {
        // Đã có hội thoại -> mở lại. Chưa có -> kiểm tra chặn / quyền riêng tư rồi mới tạo
        const existing = await findDirectConversation(req.user.id, targetUserId);
        if (existing) return res.redirect('/?conv=' + existing);
        if (!(await features.canStartDirect(req.user.id, targetUserId))) {
            return res.redirect('/friends?msg=cannot_message');
        }
    } catch (e) {
        return res.redirect('/');
    }

    getOrCreateDirectConversation(req.user.id, targetUserId, (err, convId) => {
        if (err || !convId) return res.redirect('/');
        res.redirect('/?conv=' + convId);
    });
});

// Tạo nhóm chat mới (người tạo là admin; chỉ thêm được bạn bè chưa bị chặn)
app.post('/groups/create', async (req, res) => {
    if (!req.user) return res.redirect('/login');
    const title = (req.body.title || '').trim().slice(0, 100);
    if (!title) return res.redirect('/');

    let members = req.body.members || [];
    if (!Array.isArray(members)) {
        members = [members];
    }
    const wanted = [...new Set(members.map(m => parseInt(m)).filter(id => id && id !== req.user.id))];

    try {
        let memberIds = [];
        if (wanted.length) {
            const rows = await features.q(
                `SELECT f.friend_id FROM friendships f
                 WHERE f.user_id = ? AND f.status = 'accepted' AND f.friend_id IN (?)
                   AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = f.user_id AND b.blocked_id = f.friend_id)
                                                              OR (b.blocker_id = f.friend_id AND b.blocked_id = f.user_id))`,
                [req.user.id, wanted]);
            memberIds = rows.map(r => r.friend_id);
        }

        const conv = await features.q("INSERT INTO conversations (type, title, created_by) VALUES ('group', ?, ?)", [title, req.user.id]);
        const convId = conv.insertId;
        const rows = [[convId, req.user.id, 'admin']].concat(memberIds.map(id => [convId, id, 'member']));
        await features.q('INSERT INTO conversation_members (conversation_id, user_id, role) VALUES ?', [rows]);
        res.redirect('/?conv=' + convId);
    } catch (e) {
        console.error(e);
        res.redirect('/');
    }
});

// Gửi tin nhắn qua Standard HTTP POST (Đảm bảo 100% gửi được dù trình duyệt có bật JS hay không)
app.post('/chat/send', async (req, res) => {
    if (!req.user) return res.redirect('/login');
    const convId = parseInt(req.body.conversation_id);
    const content = (req.body.content || '').trim();
    const image_url = (req.body.image_url || '').trim();

    if (!convId || (!content && !image_url)) {
        return res.redirect(convId ? '/?conv=' + convId : '/');
    }

    try {
        const r = await features.sendMessage(req.user.id, convId, content, image_url);
        if (r.status !== 200) return res.redirect('/?conv=' + convId + '&notice=cannot_send');
    } catch (e) {
        console.error(e);
    }
    res.redirect('/?conv=' + convId);
});

// ==================== MAIN CHAT VIEW (GET /) ====================

app.get('/', (req, res) => {
    if (!req.user) return res.redirect('/login');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');

    // 1. Lấy danh sách cuộc trò chuyện (kèm ghim / tắt thông báo / lưu trữ và số tin chưa đọc)
    const convSql = `
        SELECT c.id, c.type, c.title, c.avatar_url AS group_avatar, c.created_at,
               cm.muted, cm.pinned, cm.archived,
               (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) AS last_message,
               (SELECT created_at FROM messages WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) AS last_message_time,
               (SELECT COUNT(*) FROM messages mm
                 WHERE mm.conversation_id = c.id AND mm.id > cm.last_read_message_id AND mm.sender_id != ?
                   AND mm.sender_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)) AS unread,
               u.full_name AS direct_user_name,
               u.avatar_url AS direct_user_avatar,
               u.email AS direct_user_email
        FROM conversations c
        JOIN conversation_members cm ON c.id = cm.conversation_id AND cm.user_id = ?
        LEFT JOIN conversation_members cm_other ON c.id = cm_other.conversation_id AND cm_other.user_id != ? AND c.type = 'direct'
        LEFT JOIN users u ON cm_other.user_id = u.id
        ORDER BY cm.pinned DESC, COALESCE(last_message_time, c.created_at) DESC
    `;

    // 2. Lấy danh sách bạn bè đã kết bạn
    const friendsSql = `
        SELECT u.id, u.email, u.full_name, u.avatar_url
        FROM friendships f
        JOIN users u ON f.friend_id = u.id
        WHERE f.user_id = ? AND f.status = 'accepted'
        ORDER BY u.full_name ASC
    `;

    const msgSql = `
        SELECT m.id, m.content, m.image_url, m.created_at, m.sender_id,
               u.full_name AS sender_name, u.avatar_url AS sender_avatar
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        WHERE m.conversation_id = ?
        ORDER BY m.id ASC
    `;

    const membersSql = `
        SELECT u.id, u.full_name, u.email, u.avatar_url, cm.role
        FROM conversation_members cm
        JOIN users u ON u.id = cm.user_id
        WHERE cm.conversation_id = ?
        ORDER BY (cm.role = 'admin') DESC, cm.joined_at ASC, cm.id ASC
    `;

    (async () => {
        try {
            const uid = req.user.id;
            const [convList, friendList, pendingFriendsCount] = await Promise.all([
                features.q(convSql, [uid, uid, uid, uid]),
                features.q(friendsSql, [uid]),
                features.countPendingRequests(uid)
            ]);
            const mainList = convList.filter(c => !c.archived);

            // Xác định conversation đang kích hoạt
            const reqConvId = parseInt(req.query.conv) || 0;
            let activeConv = reqConvId ? convList.find(c => c.id === reqConvId) : null;
            if (!activeConv && mainList.length > 0) {
                activeConv = mainList[0];
            }

            // Nếu có active conversation -> lấy luôn tin nhắn ban đầu để render SSR ngay lập tức
            let meta = null;
            let initialMsgs = [];
            let groupMembers = [];
            if (activeConv) {
                meta = await features.getConvMeta(uid, activeConv.id);
                initialMsgs = await features.q(msgSql, [activeConv.id]);
                if (meta && meta.type === 'group') {
                    groupMembers = await features.q(membersSql, [activeConv.id]);
                }
                await features.markRead(uid, activeConv.id);
            }
            renderChatPage(convList, friendList, activeConv, initialMsgs, { meta, groupMembers, pendingFriendsCount });
        } catch (err) {
            console.error(err);
            res.status(500).send('Lỗi máy chủ, vui lòng thử lại.');
        }
    })();

    function renderChatPage(conversations, friends, activeConv, initialMessages, extra) {
        extra = extra || {};
        const meta = extra.meta || null;
        const groupMembers = extra.groupMembers || [];
        const pendingFriendsCount = extra.pendingFriendsCount || 0;
        const mainConvs = conversations.filter(c => !c.archived);
        const archivedConvs = conversations.filter(c => c.archived);
        const activeConvId = activeConv ? activeConv.id : 0;
        const isGroup = activeConv && activeConv.type === 'group';
        const activeTitle = activeConv ? (isGroup ? activeConv.title : (activeConv.direct_user_name || 'Người dùng')) : '';
        const activeAvatar = activeConv ? (isGroup ? '👥' : (activeConv.direct_user_avatar || 'https://api.dicebear.com/7.x/notionists/svg?seed=user')) : '';
        const activeStatus = activeConv ? (isGroup ? 'Nhóm trò chuyện' : (activeConv.direct_user_email || 'Trực tuyến')) : '';

        // Tính năng mới: trạng thái hoạt động, thông báo, nút thao tác, hộp thoại nhóm...
        const presence = features.presenceInfo(meta, req.user);
        const statusText = (!isGroup && presence.online) ? '🟢 Đang hoạt động' : activeStatus;
        const noticeBanner = features.noticeHtml(req.query.notice);
        const sendBlockedHtml = features.renderSendBlocked(meta);
        const headerActions = features.renderHeaderActions(meta);
        const groupAvatarSrc = (isGroup && activeConv) ? activeConv.group_avatar : '';
        const groupModalHtml = (meta && meta.type === 'group')
            ? features.renderGroupModal(meta, groupMembers, friends.filter(f => !groupMembers.some(gm => gm.id === f.id)), req.user)
            : '';
        const inputPlaceholder = 'Nhập tin nhắn... (' + (req.user.enter_to_send ? 'Enter để gửi, Shift+Enter xuống dòng' : 'Ctrl+Enter để gửi') + ')';

        res.send(`
            <!DOCTYPE html>
            <html lang="vi">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>GreenChat - Trò chuyện ${activeTitle ? '- ' + esc(activeTitle) : ''}</title>
                <script src="https://cdn.tailwindcss.com"></script>
                ${features.themeHead(req.user)}
                <link href="https://fonts.googleapis.com/css2?family=Segoe+UI:wght@400;600;700&display=swap" rel="stylesheet">
                <style>
                    body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; background-color: #f0fdf4; }
                </style>
            </head>
            <body class="h-screen flex overflow-hidden">

                <!-- 1. LEFT RAIL BAR -->
                <nav class="w-16 bg-emerald-700 flex flex-col items-center py-4 justify-between flex-shrink-0 z-30 shadow-md">
                    <div class="flex flex-col items-center gap-5 w-full">
                        <a href="/" class="w-11 h-11 rounded-2xl bg-white text-emerald-700 flex items-center justify-center font-bold text-2xl shadow-sm cursor-pointer" title="GreenChat">
                            🌿
                        </a>
                        <!-- Nút Chat (Active) -->
                        <a href="/" class="w-11 h-11 rounded-xl bg-white/20 text-white flex flex-col items-center justify-center text-sm transition-all" title="Tin nhắn">
                            <span class="text-lg">💬</span>
                            <span class="text-[9px] font-semibold">Chat</span>
                        </a>
                        <!-- Nút Bạn bè -->
                        <a href="/friends" class="relative w-11 h-11 rounded-xl hover:bg-white/10 text-white/80 flex flex-col items-center justify-center text-sm transition-all" title="Bạn bè & Kết bạn">
                            <span class="text-lg">👥</span>
                            <span class="text-[9px] font-semibold">Bạn bè</span>
                            <span id="nav-friends-badge" class="${pendingFriendsCount > 0 ? '' : 'hidden'} absolute -top-1 -right-1 bg-rose-500 text-white text-[9px] font-bold min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center shadow-xs">${pendingFriendsCount > 99 ? '99+' : pendingFriendsCount}</span>
                        </a>
                        <a href="/settings" class="w-11 h-11 rounded-xl hover:bg-white/10 text-white/80 flex flex-col items-center justify-center text-sm transition-all" title="Cài đặt">
                            <span class="text-lg">⚙️</span>
                            <span class="text-[9px] font-semibold">Cài đặt</span>
                        </a>
                    </div>

                    <div class="flex flex-col items-center gap-4">
                        <span class="text-[9px] bg-white/20 text-white px-1.5 py-0.5 rounded font-mono">${APP_VERSION}</span>
                        <a href="/logout" title="Đăng xuất" class="text-white/80 hover:text-white p-2 text-lg">
                            🚪
                        </a>
                    </div>
                </nav>

                <!-- 2. CỘT DANH SÁCH CUỘC TRÒ CHUYỆN & BẠN BÈ -->
                <div class="w-80 bg-white border-r border-emerald-100 flex flex-col flex-shrink-0">
                    <!-- User Header -->
                    <div class="p-3.5 border-b border-emerald-100 flex items-center justify-between bg-emerald-50/40">
                        <div class="flex items-center gap-2.5 min-w-0">
                            <img src="${esc(req.user.avatar_url)}" class="w-9 h-9 rounded-full object-cover ring-2 ring-emerald-600 flex-shrink-0">
                            <div class="min-w-0">
                                <h3 class="font-bold text-xs text-slate-800 truncate">${esc(req.user.full_name)}</h3>
                                <span class="text-[10px] text-emerald-700 font-semibold truncate block">${esc(req.user.email)}</span>
                            </div>
                        </div>
                        <a href="/friends" class="bg-emerald-600 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg hover:bg-emerald-700 transition-colors shadow-2xs flex-shrink-0" title="Tìm và thêm bạn bè qua Gmail">
                            + Thêm bạn
                        </a>
                    </div>

                    <!-- Thông báo lời mời kết bạn mới -->
                    <a href="/friends" id="pending-friends-banner" class="${pendingFriendsCount > 0 ? '' : 'hidden'} mx-2.5 mt-2 p-2.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl flex items-center justify-between text-xs text-amber-800 transition-colors shadow-2xs">
                        <span class="font-semibold">📩 <b id="pending-friends-count">${pendingFriendsCount}</b> lời mời kết bạn mới</span>
                        <span class="font-bold text-emerald-700">Xem →</span>
                    </a>

                    <!-- Conversation Header Action -->
                    <div class="p-2.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                        <span class="text-xs font-bold text-slate-700">Cuộc trò chuyện (${mainConvs.length})</span>
                        <button onclick="document.getElementById('group-modal').classList.remove('hidden')" 
                            class="text-xs text-emerald-700 font-bold hover:underline flex items-center gap-1 cursor-pointer">
                            + Tạo nhóm
                        </button>
                    </div>

                    <!-- Scroll Area for Chats & Friends -->
                    <div class="flex-1 overflow-y-auto p-2 space-y-3">
                        <!-- Danh sách cuộc trò chuyện -->
                        <div class="space-y-1">
                            ${mainConvs.length > 0 ? mainConvs.map(c => features.renderConvItem(c, activeConvId)).join('') : `
                                <div class="text-center py-6 px-3 bg-emerald-50/30 rounded-xl border border-dashed border-emerald-200 text-xs text-slate-500 space-y-2">
                                    <p>Chưa có hội thoại nào.</p>
                                    <a href="/friends" class="inline-block bg-emerald-600 text-white font-bold px-3 py-1.5 rounded-lg text-xs">
                                        Tìm bạn qua Gmail
                                    </a>
                                </div>
                            `}
                        </div>

                        <!-- Hội thoại đã lưu trữ -->
                        ${archivedConvs.length > 0 ? `
                            <details class="pt-1 border-t border-slate-100" ${archivedConvs.some(c => c.id === activeConvId) ? 'open' : ''}>
                                <summary class="px-1 py-1.5 text-[11px] font-bold text-slate-500 uppercase tracking-wider cursor-pointer select-none">🗄️ Đã lưu trữ (${archivedConvs.length})</summary>
                                <div class="space-y-1 mt-1">
                                    ${archivedConvs.map(c => features.renderConvItem(c, activeConvId)).join('')}
                                </div>
                            </details>
                        ` : ''}

                        <!-- Danh sách Bạn bè nhanh -->
                        ${friends && friends.length > 0 ? `
                            <div class="pt-2 border-t border-slate-100">
                                <div class="px-1 pb-1.5 flex items-center justify-between">
                                    <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Bạn bè (${friends.length})</span>
                                    <a href="/friends" class="text-[11px] text-emerald-600 font-semibold hover:underline">Quản lý</a>
                                </div>
                                <div class="space-y-1">
                                    ${friends.map(f => `
                                        <div class="flex items-center justify-between p-2 rounded-xl hover:bg-emerald-50/50 transition-colors">
                                            <div class="flex items-center gap-2.5 min-w-0">
                                                <img src="${esc(f.avatar_url)}" class="w-8 h-8 rounded-full object-cover ring-1 ring-emerald-500 flex-shrink-0">
                                                <div class="min-w-0">
                                                    <span class="text-xs font-bold text-slate-700 block truncate">${esc(f.full_name)}</span>
                                                    <span class="text-[10px] text-slate-400 block truncate">${esc(f.email)}</span>
                                                </div>
                                            </div>
                                            <form method="POST" action="/chat/start" class="m-0 flex-shrink-0">
                                                <input type="hidden" name="user_id" value="${f.id}">
                                                <button type="submit" class="bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-[10px] font-bold px-2 py-1 rounded-md transition-colors cursor-pointer" title="Nhắn tin với ${esc(f.full_name)}">
                                                    💬 Chat
                                                </button>
                                            </form>
                                        </div>
                                    `).join('')}
                                </div>
                            </div>
                        ` : ''}

                    </div>
                </div>

                <!-- 3. KHUNG CHAT CHÍNH -->
                <div class="flex-1 flex flex-col bg-[#f0fdf4] overflow-hidden">
                    
                    ${activeConv ? `
                        <!-- Chat Header khi có conversation -->
                        <div class="h-14 bg-white border-b border-emerald-100 px-5 flex items-center justify-between flex-shrink-0 shadow-xs">
                            <div class="flex items-center gap-3 min-w-0">
                                <div id="chat-header-avatar" class="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-base flex-shrink-0 overflow-hidden">
                                    ${isGroup
                                        ? (groupAvatarSrc ? '<img src="' + esc(groupAvatarSrc) + '" class="w-10 h-10 rounded-full object-cover ring-2 ring-emerald-600">' : '👥')
                                        : (activeConv.direct_user_avatar ? '<img src="' + esc(activeConv.direct_user_avatar) + '" class="w-10 h-10 rounded-full object-cover ring-2 ring-emerald-600">' : '👤')}
                                </div>
                                <div class="min-w-0">
                                    <h3 id="chat-header-title" class="font-bold text-sm text-slate-800 truncate">${esc(activeTitle)}</h3>
                                    <p id="chat-header-status" data-default="${esc(activeStatus)}" class="text-[11px] text-emerald-600 font-medium">${esc(statusText)}</p>
                                </div>
                            </div>
                            <div class="flex items-center gap-3">
                                ${headerActions}
                                <span class="text-xs text-slate-400 font-mono">host: ${os.hostname().slice(0, 8)}</span>
                            </div>
                        </div>

                        ${noticeBanner}
                        <div id="new-conv-banner" class="hidden mx-4 mt-3 p-3 bg-sky-100 border border-sky-200 text-sky-800 font-bold text-xs rounded-xl shadow-xs">
                            Có hội thoại mới. <a href="/" class="underline">Tải lại trang</a> để xem.
                        </div>

                        <!-- Messages Stream (SSR render sẵn các tin nhắn đã có) -->
                        <div id="messages-stream" class="flex-1 overflow-y-auto p-4 space-y-2">
                            ${initialMessages && initialMessages.length > 0 ? initialMessages.map(m => {
                                const isMe = m.sender_id === req.user.id;
                                const time = new Date(m.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
                                const imageTag = m.image_url ? '<a href="' + esc(m.image_url) + '" target="_blank" rel="noopener"><img src="' + esc(m.image_url) + '" class="rounded-xl mt-1.5 max-h-60 object-cover cursor-pointer"></a>' : '';

                                if (isMe) {
                                    return `
                                        <div class="flex justify-end gap-2 my-1.5 group">
                                            <button onclick="deleteMsg(${m.id})" class="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-500 text-xs self-center transition-opacity cursor-pointer" title="Xóa tin nhắn">🗑️</button>
                                            <div class="max-w-[70%] text-right">
                                                <div class="bg-emerald-600 text-white text-xs px-4 py-2.5 rounded-2xl rounded-tr-none shadow-xs text-left inline-block">
                                                    ${m.content ? '<span style="white-space:pre-wrap;word-break:break-word">' + m.content.replace(/</g, "&lt;").replace(/>/g, "&gt;") + '</span>' : ''}
                                                    ${imageTag}
                                                </div>
                                                <span class="text-[10px] text-emerald-800/60 block mt-0.5">${time}</span>
                                            </div>
                                        </div>
                                    `;
                                } else {
                                    return `
                                        <div class="flex items-start gap-2.5 my-1.5">
                                            <img src="${esc(m.sender_avatar)}" class="w-8 h-8 rounded-full object-cover flex-shrink-0 mt-0.5 ring-1 ring-emerald-200">
                                            <div class="max-w-[70%]">
                                                <span class="text-[11px] font-semibold text-slate-700 block mb-0.5">${esc(m.sender_name)}</span>
                                                <div class="bg-white border border-emerald-100 text-slate-800 text-xs px-4 py-2.5 rounded-2xl rounded-tl-none shadow-xs inline-block">
                                                    ${m.content ? '<span style="white-space:pre-wrap;word-break:break-word">' + m.content.replace(/</g, "&lt;").replace(/>/g, "&gt;") + '</span>' : ''}
                                                    ${imageTag}
                                                </div>
                                                <span class="text-[10px] text-slate-400 block mt-0.5">${time}</span>
                                            </div>
                                        </div>
                                    `;
                                }
                            }).join('') : `
                                <div class="text-center py-20 text-slate-400 text-xs space-y-1">
                                    <div class="text-3xl">🌿</div>
                                    <p class="font-semibold text-slate-600">Chưa có tin nhắn nào trong hội thoại này.</p>
                                    <p class="text-slate-400">Hãy nhập tin nhắn bên dưới để bắt đầu trò chuyện ngay!</p>
                                </div>
                            `}
                        </div>

                        <!-- Chat Input Area (LUÔN HIỂN THỊ SẴN SÀNG ĐỂ GỬI) -->
                        ${sendBlockedHtml ? sendBlockedHtml : `<div id="chat-input-area" class="p-3 bg-white border-t border-emerald-100 flex-shrink-0">
                            <div class="flex gap-2.5 mb-2 text-sm text-slate-500 items-center">
                                <button type="button" onclick="sendQuickEmoji('👍')" class="hover:scale-125 transition-transform cursor-pointer">👍</button>
                                <button type="button" onclick="sendQuickEmoji('❤️')" class="hover:scale-125 transition-transform cursor-pointer">❤️</button>
                                <button type="button" onclick="sendQuickEmoji('🌿')" class="hover:scale-125 transition-transform cursor-pointer">🌿</button>
                                <button type="button" onclick="sendQuickEmoji('🔥')" class="hover:scale-125 transition-transform cursor-pointer">🔥</button>
                                <button type="button" onclick="sendQuickEmoji('😂')" class="hover:scale-125 transition-transform cursor-pointer">😂</button>
                                <button type="button" onclick="sendQuickEmoji('🎉')" class="hover:scale-125 transition-transform cursor-pointer">🎉</button>
                                <button type="button" onclick="toggleMediaInput()" class="hover:text-emerald-600 text-xs flex items-center gap-1 font-semibold ml-auto cursor-pointer">
                                    📷 Gửi link ảnh
                                </button>
                            </div>

                            <div id="media-input-box" class="mb-2 hidden">
                                <input type="url" name="image_url" id="msg-image-url" form="chat-form" placeholder="Dán link ảnh (https://...)" 
                                    class="w-full text-xs px-3 py-1.5 bg-emerald-50/50 border border-emerald-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500">
                            </div>

                            <!-- Form gửi tin nhắn: hỗ trợ cả AJAX và POST trực tiếp -->
                            <form id="chat-form" method="POST" action="/chat/send" onsubmit="sendMessage(event)" class="flex items-end gap-2">
                                <input type="hidden" name="conversation_id" id="form-conv-id" value="${activeConvId}">
                                <textarea name="content" id="msg-input" rows="1" placeholder="${inputPlaceholder}" required autocomplete="off" autofocus
                                    oninput="autoGrow(this)" onkeydown="onMsgKeydown(event)"
                                    class="flex-1 resize-none max-h-32 bg-emerald-50/50 text-xs px-4 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white border border-emerald-200 transition-all text-slate-800 font-medium"></textarea>
                                <button type="submit" 
                                    class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer">
                                    <span>Gửi</span> <span>➤</span>
                                </button>
                            </form>
                        </div>`}
                    ` : `
                        <!-- Zero State khi chưa có conversation nào -->
                        <div class="h-14 bg-white border-b border-emerald-100 px-5 flex items-center justify-between flex-shrink-0 shadow-xs">
                            <h3 class="font-bold text-sm text-slate-800">GreenChat</h3>
                            <span class="text-xs text-slate-400 font-mono">host: ${os.hostname().slice(0, 8)}</span>
                        </div>

                        <div class="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
                            <div class="w-16 h-16 rounded-3xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-3xl font-bold shadow-sm">
                                🌿
                            </div>
                            <div class="max-w-md space-y-2">
                                <h3 class="text-xl font-bold text-slate-800">Chào mừng, ${esc(req.user.full_name)}!</h3>
                                <p class="text-xs text-slate-500 leading-relaxed">
                                    Bạn chưa có cuộc trò chuyện nào. Hãy kết bạn bằng Gmail để bắt đầu nhắn tin hoặc tạo một nhóm trò chuyện mới!
                                </p>
                            </div>
                            <div class="flex gap-3 pt-2">
                                <a href="/friends" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl transition-colors shadow-sm flex items-center gap-2">
                                    👥 Tìm bạn qua Gmail
                                </a>
                                <button onclick="document.getElementById('group-modal').classList.remove('hidden')" class="bg-white border border-emerald-200 hover:bg-emerald-50 text-emerald-700 font-bold text-xs px-5 py-2.5 rounded-xl transition-colors shadow-2xs cursor-pointer">
                                    + Tạo nhóm mới
                                </button>
                            </div>
                        </div>
                    `}

                </div>

                <!-- MODAL TẠO NHÓM CHAT MỚI -->
                <div id="group-modal" class="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] hidden">
                    <div class="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 border border-emerald-100">
                        <div class="flex justify-between items-center border-b border-slate-100 pb-3">
                            <h3 class="font-bold text-base text-slate-800">Tạo nhóm chat mới</h3>
                            <button type="button" onclick="document.getElementById('group-modal').classList.add('hidden')" class="text-slate-400 hover:text-slate-700 text-xl font-bold cursor-pointer">&times;</button>
                        </div>

                        <form method="POST" action="/groups/create" class="space-y-4">
                            <div>
                                <label class="block text-xs font-semibold text-slate-600 mb-1">Tên nhóm</label>
                                <input type="text" name="title" placeholder="Ví dụ: Nhóm Đồ Án DevOps..." required
                                    class="w-full text-xs px-3.5 py-2.5 bg-emerald-50/50 border border-emerald-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900">
                            </div>

                            ${friends && friends.length > 0 ? `
                                <div>
                                    <label class="block text-xs font-semibold text-slate-600 mb-1.5">Chọn bạn bè tham gia nhóm:</label>
                                    <div class="max-h-36 overflow-y-auto space-y-1 border border-emerald-100 rounded-xl p-2 bg-emerald-50/20">
                                        ${friends.map(f => `
                                            <label class="flex items-center gap-2.5 p-1.5 hover:bg-emerald-100/50 rounded-lg cursor-pointer text-xs">
                                                <input type="checkbox" name="members" value="${f.id}" class="rounded text-emerald-600 focus:ring-emerald-500">
                                                <img src="${esc(f.avatar_url)}" class="w-6 h-6 rounded-full object-cover">
                                                <span class="font-medium text-slate-800 truncate">${esc(f.full_name)}</span>
                                            </label>
                                        `).join('')}
                                    </div>
                                </div>
                            ` : ''}

                            <button type="submit" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2.5 rounded-xl transition-colors shadow-sm cursor-pointer">
                                Tạo nhóm ngay
                            </button>
                        </form>
                    </div>
                </div>

                <!-- HỘP THOẠI THÔNG TIN / QUẢN LÝ NHÓM -->
                ${groupModalHtml}

                <!-- JAVASCRIPT REAL-TIME CHAT -->
                <script>
                    var currentUserId = ${req.user.id};
                    var activeConvId = ${activeConvId};
                    var enterToSend = ${req.user.enter_to_send ? 'true' : 'false'};
                    var soundEnabled = ${req.user.sound_enabled ? 'true' : 'false'};
                    var titleBadge = ${req.user.title_badge ? 'true' : 'false'};
                    var baseTitle = document.title;
                    var pollTimer = null;
                    var unreadTimer = null;
                    var knownLatest = null;
                    var hiddenCount = 0;
                    var lastUnreadTotal = 0;
                    var lastPendingFriends = ${pendingFriendsCount};
                    var lastRenderKey = '';
                    var audioCtx = null;

                    function escapeHtml(str) {
                        if (!str) return '';
                        return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
                    }

                    // ---------- Hộp thoại nhóm ----------
                    function openGroupInfo() {
                        var m = document.getElementById('group-info-modal');
                        if (m) m.classList.remove('hidden');
                    }
                    function closeGroupInfo() {
                        var m = document.getElementById('group-info-modal');
                        if (m) m.classList.add('hidden');
                    }

                    // ---------- Âm báo ----------
                    function initAudio() {
                        try {
                            if (!audioCtx) {
                                var AC = window.AudioContext || window.webkitAudioContext;
                                if (AC) audioCtx = new AC();
                            }
                            if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
                        } catch (e) {}
                    }
                    document.addEventListener('click', initAudio);
                    document.addEventListener('keydown', initAudio);

                    function playBeep() {
                        try {
                            if (!audioCtx) return;
                            var o = audioCtx.createOscillator();
                            var g = audioCtx.createGain();
                            var t = audioCtx.currentTime;
                            o.type = 'sine';
                            o.frequency.setValueAtTime(880, t);
                            o.frequency.setValueAtTime(1175, t + 0.12);
                            g.gain.setValueAtTime(0.0001, t);
                            g.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
                            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
                            o.connect(g);
                            g.connect(audioCtx.destination);
                            o.start(t);
                            o.stop(t + 0.4);
                        } catch (e) {}
                    }

                    // ---------- Số tin chưa đọc trên tiêu đề tab ----------
                    function updateTitle() {
                        if (!titleBadge) { document.title = baseTitle; return; }
                        var n = lastUnreadTotal + hiddenCount;
                        document.title = (n > 0 ? '(' + (n > 99 ? '99+' : n) + ') ' : '') + baseTitle;
                    }

                    document.addEventListener('visibilitychange', function() {
                        if (!document.hidden) {
                            hiddenCount = 0;
                            updateTitle();
                        }
                    });

                    function updateFriendBadges(pf) {
                        var navBadge = document.getElementById('nav-friends-badge');
                        if (navBadge) {
                            if (pf > 0) {
                                navBadge.innerText = pf > 99 ? '99+' : pf;
                                navBadge.classList.remove('hidden');
                            } else {
                                navBadge.classList.add('hidden');
                            }
                        }
                        var banner = document.getElementById('pending-friends-banner');
                        var cnt = document.getElementById('pending-friends-count');
                        if (cnt) cnt.innerText = pf;
                        if (banner) {
                            if (pf > 0) banner.classList.remove('hidden');
                            else banner.classList.add('hidden');
                        }
                        if (pf > lastPendingFriends && soundEnabled) playBeep();
                        lastPendingFriends = pf;
                    }

                    function pollUnread() {
                        fetch('/api/unread')
                            .then(function(res) {
                                var pf = parseInt(res.headers.get('X-Pending-Friends') || '0', 10);
                                updateFriendBadges(isNaN(pf) ? 0 : pf);
                                return res.json();
                            })
                            .then(function(items) {
                                if (!items || !items.length) { lastUnreadTotal = 0; updateTitle(); if (knownLatest === null) knownLatest = {}; return; }
                                var first = (knownLatest === null);
                                if (first) knownLatest = {};
                                var total = 0;
                                var ring = false;
                                var missing = false;

                                for (var i = 0; i < items.length; i++) {
                                    var it = items[i];
                                    var isActive = (it.conversation_id === activeConvId);
                                    var n = isActive ? 0 : it.unread;

                                    var badge = document.getElementById('badge-' + it.conversation_id);
                                    if (badge) {
                                        if (n > 0) {
                                            badge.innerText = n > 99 ? '99+' : n;
                                            badge.classList.remove('hidden');
                                        } else {
                                            badge.classList.add('hidden');
                                        }
                                        badge.style.background = it.muted ? '#94a3b8' : '';
                                    } else if (it.latest_id > 0 && !document.getElementById('conv-item-' + it.conversation_id)) {
                                        missing = true;
                                    }

                                    if (!it.muted) total += n;

                                    var prev = knownLatest[it.conversation_id] || 0;
                                    if (!first && !it.muted && it.latest_id > prev && (!isActive || document.hidden)) {
                                        ring = true;
                                        if (document.hidden) hiddenCount++;
                                    }
                                    if (it.latest_id > prev) knownLatest[it.conversation_id] = it.latest_id;
                                }

                                if (ring && soundEnabled) playBeep();
                                lastUnreadTotal = total;
                                updateTitle();

                                var banner = document.getElementById('new-conv-banner');
                                if (banner && missing) banner.classList.remove('hidden');
                            })
                            .catch(function(err) {
                                console.error('Unread polling error:', err);
                            });
                    }

                    // ---------- Tin nhắn ----------
                    function loadMessages() {
                        if (!activeConvId) return;
                        fetch('/api/messages?conversation_id=' + activeConvId)
                            .then(function(res) { return res.json(); })
                            .then(function(data) {
                                var container = document.getElementById('messages-stream');
                                if (!container || !data || !data.messages) return;
                                var messages = data.messages;

                                // Trạng thái "Đang hoạt động" (chỉ chat 1-1, tôn trọng cài đặt riêng tư)
                                var st = document.getElementById('chat-header-status');
                                if (st && data.is_direct) {
                                    st.innerText = data.online ? '🟢 Đang hoạt động' : (st.getAttribute('data-default') || '');
                                }

                                if (messages.length === 0) {
                                    container.innerHTML = '<div class="text-center py-20 text-slate-400 text-xs space-y-1"><div class="text-3xl">🌿</div><p class="font-semibold text-slate-600">Chưa có tin nhắn nào trong hội thoại này.</p><p class="text-slate-400">Hãy gửi lời chào đầu tiên!</p></div>';
                                    lastRenderKey = '';
                                    return;
                                }

                                // Không vẽ lại nếu không có gì thay đổi (tránh giật khi đang chọn chữ)
                                var ids = [];
                                for (var k = 0; k < messages.length; k++) ids.push(messages[k].id);
                                var key = ids.join(',') + '|' + data.seen_up_to;
                                if (key === lastRenderKey) return;
                                lastRenderKey = key;

                                var lastMineId = 0;
                                for (var j = 0; j < messages.length; j++) {
                                    if (messages[j].sender_id === currentUserId && messages[j].id > lastMineId) lastMineId = messages[j].id;
                                }

                                var isAtBottom = container.scrollHeight - container.scrollTop <= container.clientHeight + 150;
                                var html = '';
                                var textStyle = ' style="white-space:pre-wrap;word-break:break-word"';

                                for (var i = 0; i < messages.length; i++) {
                                    var m = messages[i];
                                    var isMe = m.sender_id === currentUserId;
                                    var time = new Date(m.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
                                    var imageTag = m.image_url ? '<a href="' + escapeHtml(m.image_url) + '" target="_blank" rel="noopener"><img src="' + escapeHtml(m.image_url) + '" class="rounded-xl mt-1.5 max-h-60 object-cover cursor-pointer"></a>' : '';

                                    if (isMe) {
                                        var seenText = '';
                                        if (data.is_direct && data.seen_up_to !== null && data.seen_up_to !== undefined && m.id === lastMineId && data.seen_up_to >= m.id) {
                                            seenText = ' · ✓✓ Đã xem';
                                        }
                                        html += '<div class="flex justify-end gap-2 my-1.5 group">' +
                                            '<button onclick="deleteMsg(' + m.id + ')" class="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-500 text-xs self-center transition-opacity cursor-pointer" title="Xóa tin nhắn">🗑️</button>' +
                                            '<div class="max-w-[70%] text-right">' +
                                                '<div class="bg-emerald-600 text-white text-xs px-4 py-2.5 rounded-2xl rounded-tr-none shadow-xs text-left inline-block">' +
                                                    (m.content ? '<span' + textStyle + '>' + escapeHtml(m.content) + '</span>' : '') +
                                                    imageTag +
                                                '</div>' +
                                                '<span class="text-[10px] text-emerald-800/60 block mt-0.5">' + time + seenText + '</span>' +
                                            '</div>' +
                                        '</div>';
                                    } else {
                                        html += '<div class="flex items-start gap-2.5 my-1.5">' +
                                            '<img src="' + escapeHtml(m.sender_avatar) + '" class="w-8 h-8 rounded-full object-cover flex-shrink-0 mt-0.5 ring-1 ring-emerald-200">' +
                                            '<div class="max-w-[70%]">' +
                                                '<span class="text-[11px] font-semibold text-slate-700 block mb-0.5">' + escapeHtml(m.sender_name) + '</span>' +
                                                '<div class="bg-white border border-emerald-100 text-slate-800 text-xs px-4 py-2.5 rounded-2xl rounded-tl-none shadow-xs inline-block">' +
                                                    (m.content ? '<span' + textStyle + '>' + escapeHtml(m.content) + '</span>' : '') +
                                                    imageTag +
                                                '</div>' +
                                                '<span class="text-[10px] text-slate-400 block mt-0.5">' + time + '</span>' +
                                            '</div>' +
                                        '</div>';
                                    }
                                }

                                container.innerHTML = html;
                                if (isAtBottom) {
                                    container.scrollTop = container.scrollHeight;
                                }
                            })
                            .catch(function(err) {
                                console.error('Polling error:', err);
                            });
                    }

                    function autoGrow(el) {
                        el.style.height = 'auto';
                        el.style.height = Math.min(el.scrollHeight, 128) + 'px';
                    }

                    // Enter để gửi / xuống dòng theo cài đặt (bỏ qua khi đang gõ tiếng Việt bằng bộ gõ IME)
                    function onMsgKeydown(e) {
                        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
                        var shouldSend = enterToSend ? !e.shiftKey : (e.ctrlKey || e.metaKey);
                        if (shouldSend) {
                            e.preventDefault();
                            sendMessage();
                        }
                    }

                    function sendMessage(e) {
                        if (e) e.preventDefault();
                        var input = document.getElementById('msg-input');
                        var imgInput = document.getElementById('msg-image-url');
                        var content = input ? input.value.trim() : '';
                        var image_url = imgInput ? imgInput.value.trim() : '';

                        if (!content && !image_url) return;

                        if (!activeConvId) {
                            alert('Vui lòng chọn hoặc bắt đầu một cuộc trò chuyện để gửi tin nhắn!');
                            return;
                        }

                        var originalText = input.value;
                        input.value = '';
                        input.style.height = 'auto';
                        if (imgInput) imgInput.value = '';
                        var mediaBox = document.getElementById('media-input-box');
                        if (mediaBox) mediaBox.classList.add('hidden');

                        fetch('/api/messages', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                conversation_id: activeConvId,
                                content: content,
                                image_url: image_url
                            })
                        })
                        .then(function(res) {
                            if (res.status === 403) {
                                return res.json().then(function(j) { throw { handled: true, msg: j.error }; });
                            }
                            if (!res.ok) throw new Error('Send failed');
                            return res.json();
                        })
                        .then(function() {
                            lastRenderKey = '';
                            loadMessages();
                            if (input) input.focus();
                        })
                        .catch(function(err) {
                            if (err && err.handled) {
                                alert(err.msg || 'Không thể gửi tin nhắn.');
                                if (input) input.value = originalText;
                                return;
                            }
                            console.error('Fetch send failed, fallback to form submit:', err);
                            if (input) input.value = originalText;
                            var form = document.getElementById('chat-form');
                            if (form) form.submit();
                        });
                    }

                    function deleteMsg(id) {
                        if (!confirm('Bạn có muốn xóa tin nhắn này?')) return;
                        fetch('/api/messages/delete', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ message_id: id })
                        }).then(function() {
                            lastRenderKey = '';
                            loadMessages();
                        });
                    }

                    function sendQuickEmoji(emoji) {
                        var input = document.getElementById('msg-input');
                        if (!input) return;
                        input.value = input.value ? input.value + ' ' + emoji : emoji;
                        input.focus();
                    }

                    function toggleMediaInput() {
                        var box = document.getElementById('media-input-box');
                        if (box) box.classList.toggle('hidden');
                    }

                    window.onload = function() {
                        var container = document.getElementById('messages-stream');
                        if (container) {
                            container.scrollTop = container.scrollHeight;
                        }
                        if (activeConvId) {
                            loadMessages();
                            pollTimer = setInterval(loadMessages, 2000);
                        }
                        pollUnread();
                        unreadTimer = setInterval(pollUnread, 3000);
                    };
                </script>
            </body>
            </html>
        `);
    }
});

// APIs cho Real-time Polling
app.get('/api/messages', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    const convId = parseInt(req.query.conversation_id);
    if (!convId) return res.json({ messages: [] });

    const sql = `
        SELECT m.id, m.content, m.image_url, m.created_at, m.sender_id,
               u.full_name AS sender_name, u.avatar_url AS sender_avatar
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        WHERE m.conversation_id = ?
        ORDER BY m.id ASC
    `;

    try {
        // Chỉ thành viên của hội thoại mới được đọc tin nhắn
        const meta = await features.getConvMeta(req.user.id, convId);
        if (!meta) return res.status(403).json({ error: 'Bạn không thuộc cuộc trò chuyện này' });

        const messages = await features.q(sql, [convId]);
        await features.markRead(req.user.id, convId);
        const presence = features.presenceInfo(meta, req.user);

        res.json({
            messages: messages || [],
            is_direct: meta.type === 'direct',
            online: presence.online,
            seen_up_to: presence.seenUpTo,
            send_block_reason: meta.send_block_reason
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/messages', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    const convId = parseInt(req.body.conversation_id);
    const content = (req.body.content || '').trim();
    const image_url = (req.body.image_url || '').trim();
    if (!convId || (!content && !image_url)) return res.status(400).json({ error: 'Nội dung trống' });

    try {
        const r = await features.sendMessage(req.user.id, convId, content, image_url);
        if (r.status !== 200) return res.status(r.status).json({ error: r.error });
        res.json({ success: true, message_id: r.id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/messages/delete', (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    const msgId = parseInt(req.body.message_id);
    db.query('DELETE FROM messages WHERE id = ? AND sender_id = ?', [msgId, req.user.id], () => {
        res.json({ success: true });
    });
});

const PORT = process.env.PORT || 3000;

// Nâng cấp cấu trúc DB tự động (an toàn khi chạy lại), xong mới mở cổng
runMigrations(db)
    .then(() => app.listen(PORT, () => console.log(`GreenChat running on port ${PORT}`)))
    .catch(err => {
        console.error('Migration thất bại:', err);
        process.exit(1);
    });
