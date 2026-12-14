// ============================================================
// settings.js - Các tính năng mở rộng của GreenChat
//   * Trang Cài đặt (thông báo, phím Enter, quyền riêng tư, danh sách chặn)
//   * Chặn / bỏ chặn người dùng
//   * Ghim / lưu trữ / tắt thông báo từng hội thoại
//   * Quản lý nhóm (đổi tên, ảnh, thêm/xóa thành viên, admin, rời nhóm)
//   * Hồ sơ cá nhân, đổi mật khẩu, giao diện (xem profile.js và theme.js)
//   * API đếm tin chưa đọc
// Dùng trong server.js:  const features = require('./settings')(app, db, { APP_VERSION });
// ============================================================

const { themeHead } = require('./theme');

module.exports = function (app, db, opts = {}) {
    const APP_VERSION = opts.APP_VERSION || '';

    // ---------- Tiện ích ----------
    const q = (sql, params) => new Promise((resolve, reject) => {
        db.query(sql, params || [], (err, rows) => (err ? reject(err) : resolve(rows)));
    });

    function esc(s) {
        return String(s === null || s === undefined ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    }

    function safeBack(b, fallback) {
        return (typeof b === 'string' && b.startsWith('/') && !b.startsWith('//')) ? b : fallback;
    }

    function withParam(url, key, val) {
        return url + (url.includes('?') ? '&' : '?') + key + '=' + encodeURIComponent(val);
    }

    const flag = (v) => {
        const x = Array.isArray(v) ? v[v.length - 1] : v;
        return String(x) === '1' ? 1 : 0;
    };

    const toIdList = (v) => {
        let arr = v || [];
        if (!Array.isArray(arr)) arr = [arr];
        return [...new Set(arr.map(x => parseInt(x)).filter(x => x))];
    };

    // ---------- Thông báo (banner) ----------
    const NOTICES = {
        saved: ['ok', '✓ Đã lưu cài đặt.'],
        blocked: ['warn', '🚫 Đã chặn người dùng này.'],
        unblocked: ['ok', '✓ Đã bỏ chặn.'],
        cannot_send: ['err', 'Bạn không thể gửi tin nhắn trong cuộc trò chuyện này.'],
        cannot_message: ['err', 'Bạn không thể nhắn tin cho người này (bị chặn hoặc người này chỉ nhận tin từ bạn bè).'],
        cannot_add: ['err', 'Không thể kết bạn với người này (bị chặn hoặc người này không nhận lời mời kết bạn).'],
        group_updated: ['ok', '✓ Đã cập nhật thông tin nhóm.'],
        members_added: ['ok', '✓ Đã thêm thành viên vào nhóm.'],
        member_removed: ['ok', '✓ Đã xóa thành viên khỏi nhóm.'],
        role_changed: ['ok', '✓ Đã thay đổi quyền thành viên.'],
        left_group: ['ok', '✓ Bạn đã rời nhóm.'],
        no_permission: ['err', 'Bạn không có quyền thực hiện thao tác này.'],
        invalid_url: ['err', 'Link ảnh không hợp lệ (phải bắt đầu bằng http:// hoặc https://).'],
        nothing_selected: ['err', 'Bạn chưa chọn ai để thêm.'],
        profile_saved: ['ok', '✓ Đã cập nhật hồ sơ cá nhân.'],
        profile_name_required: ['err', 'Tên hiển thị không được để trống.'],
        avatar_too_long: ['err', 'Link ảnh quá dài (tối đa 500 ký tự).'],
        pw_changed: ['ok', '✓ Đã đổi mật khẩu thành công.'],
        pw_missing: ['err', 'Vui lòng nhập đầy đủ mật khẩu hiện tại, mật khẩu mới và phần nhập lại.'],
        pw_wrong: ['err', 'Mật khẩu hiện tại không đúng.'],
        pw_short: ['err', 'Mật khẩu mới phải từ 6 đến 100 ký tự.'],
        pw_mismatch: ['err', 'Mật khẩu mới và phần nhập lại không khớp.'],
        pw_same: ['err', 'Mật khẩu mới phải khác mật khẩu hiện tại.'],
        appearance_saved: ['ok', '✓ Đã lưu giao diện.']
    };

    function noticeHtml(code) {
        const n = NOTICES[code];
        if (!n) return '';
        const cls = n[0] === 'ok' ? 'bg-emerald-100 border-emerald-200 text-emerald-800'
            : n[0] === 'warn' ? 'bg-amber-100 border-amber-200 text-amber-800'
                : 'bg-rose-100 border-rose-200 text-rose-800';
        return `<div class="mx-4 mt-3 p-3 ${cls} border font-bold text-xs rounded-xl shadow-xs">${esc(n[1])}</div>`;
    }

    // Hồ sơ, đổi mật khẩu, giao diện (đăng ký các route /settings/profile, /settings/password, /settings/appearance)
    const profileUi = require('./profile')(app, db, { q, esc });

    // ---------- Truy vấn hội thoại ----------
    // Trả về thông tin hội thoại nếu user là thành viên, ngược lại trả null
    async function getConvMeta(userId, convId) {
        if (!convId) return null;
        const rows = await q(
            `SELECT c.id, c.type, c.title, c.avatar_url, c.created_by,
                    cm.role AS my_role, cm.muted, cm.pinned, cm.archived
             FROM conversations c
             JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = ?
             WHERE c.id = ?`, [userId, convId]);
        if (!rows.length) return null;

        const meta = rows[0];
        meta.is_admin = meta.my_role === 'admin';
        meta.is_creator = meta.created_by === userId;
        meta.other = null;
        meta.send_block_reason = null;

        if (meta.type === 'direct') {
            const o = await q(
                `SELECT u.id, u.full_name, u.email, u.avatar_url, u.show_online, u.show_seen, u.who_can_message,
                        (u.last_seen IS NOT NULL AND u.last_seen > NOW() - INTERVAL 20 SECOND) AS online,
                        cmo.last_read_message_id AS last_read,
                        (SELECT COUNT(*) FROM blocks WHERE blocker_id = ? AND blocked_id = u.id) AS blocked_by_me,
                        (SELECT COUNT(*) FROM blocks WHERE blocker_id = u.id AND blocked_id = ?) AS blocked_me,
                        (SELECT COUNT(*) FROM friendships WHERE user_id = ? AND friend_id = u.id AND status = 'accepted') AS is_friend
                 FROM conversation_members cmo
                 JOIN users u ON u.id = cmo.user_id
                 WHERE cmo.conversation_id = ? AND cmo.user_id != ? LIMIT 1`,
                [userId, userId, userId, convId, userId]);
            if (o.length) {
                meta.other = o[0];
                if (Number(o[0].blocked_by_me)) meta.send_block_reason = 'blocked_by_me';
                else if (Number(o[0].blocked_me)) meta.send_block_reason = 'blocked_me';
                else if (o[0].who_can_message === 'friends' && !Number(o[0].is_friend)) meta.send_block_reason = 'privacy';
            }
        }
        return meta;
    }

    // Trạng thái "đang hoạt động" và "đã xem" (tôn trọng cài đặt riêng tư của cả 2 phía)
    function presenceInfo(meta, me) {
        const res = { online: false, seenUpTo: null };
        if (!meta || meta.type !== 'direct' || !meta.other) return res;
        if (me.show_online && meta.other.show_online && Number(meta.other.online)) res.online = true;
        if (me.show_seen && meta.other.show_seen) res.seenUpTo = meta.other.last_read || 0;
        return res;
    }

    async function markRead(userId, convId) {
        await q(
            `UPDATE conversation_members
             SET last_read_message_id = GREATEST(last_read_message_id, COALESCE((SELECT MAX(id) FROM messages WHERE conversation_id = ?), 0))
             WHERE conversation_id = ? AND user_id = ?`, [convId, convId, userId]);
    }

    const SEND_ERRORS = {
        not_member: 'Bạn không thuộc cuộc trò chuyện này.',
        blocked_by_me: 'Bạn đã chặn người này. Hãy bỏ chặn để tiếp tục nhắn tin.',
        blocked_me: 'Bạn không thể gửi tin nhắn cho người này.',
        privacy: 'Người này chỉ nhận tin nhắn từ bạn bè.'
    };

    // Gửi tin nhắn có kiểm tra thành viên / chặn / quyền riêng tư
    async function sendMessage(userId, convId, content, imageUrl) {
        const meta = await getConvMeta(userId, convId);
        if (!meta) return { status: 403, error: SEND_ERRORS.not_member };
        if (meta.send_block_reason) return { status: 403, error: SEND_ERRORS[meta.send_block_reason] };

        // Chỉ nhận link ảnh http(s) (chặn javascript:... )
        const img = /^https?:\/\//i.test(imageUrl || '') ? imageUrl : '';
        const text = (content || '').trim();
        if (!text && !img) return { status: 400, error: 'Nội dung trống' };

        const r = await q(
            'INSERT INTO messages (conversation_id, sender_id, content, image_url) VALUES (?, ?, ?, ?)',
            [convId, userId, text, img]);
        // Có tin nhắn mới -> tự bỏ lưu trữ hội thoại
        await q('UPDATE conversation_members SET archived = 0 WHERE conversation_id = ?', [convId]);
        return { status: 200, id: r.insertId };
    }

    async function isBlockedEither(a, b) {
        const r = await q(
            'SELECT COUNT(*) AS n FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)',
            [a, b, b, a]);
        return Number(r[0].n) > 0;
    }

    // Có được phép TẠO cuộc trò chuyện 1-1 mới với người này không?
    async function canStartDirect(me, targetId) {
        if (await isBlockedEither(me, targetId)) return false;
        const t = await q('SELECT who_can_message FROM users WHERE id = ?', [targetId]);
        if (!t.length) return false;
        if (t[0].who_can_message === 'friends') {
            const f = await q("SELECT COUNT(*) AS n FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'accepted'", [me, targetId]);
            return Number(f[0].n) > 0;
        }
        return true;
    }

    async function countPendingRequests(userId) {
        const r = await q(
            `SELECT COUNT(*) AS n FROM friendships f
             WHERE f.friend_id = ? AND f.status = 'pending'
               AND NOT EXISTS (SELECT 1 FROM blocks b
                               WHERE (b.blocker_id = ? AND b.blocked_id = f.user_id)
                                  OR (b.blocker_id = f.user_id AND b.blocked_id = ?))`,
            [userId, userId, userId]
        );
        return Number(r[0] && r[0].n) || 0;
    }

    async function canAddFriend(me, targetId) {
        if (await isBlockedEither(me, targetId)) return false;
        const t = await q('SELECT who_can_add_friend FROM users WHERE id = ?', [targetId]);
        return t.length > 0 && t[0].who_can_add_friend !== 'nobody';
    }

    // ---------- Giao diện dùng chung ----------
    function renderConvItem(c, activeId) {
        const isGrp = c.type === 'group';
        const name = isGrp ? c.title : (c.direct_user_name || 'Người dùng');
        const avatarSrc = isGrp ? c.group_avatar : c.direct_user_avatar;
        const avatar = avatarSrc
            ? `<img src="${esc(avatarSrc)}" class="w-10 h-10 rounded-full object-cover">`
            : (isGrp ? '👥' : '👤');
        const subText = c.last_message || (isGrp ? 'Nhóm trò chuyện' : c.direct_user_email);
        const isCurrent = c.id === activeId;
        const unread = isCurrent ? 0 : (Number(c.unread) || 0);
        const badgeBg = c.muted ? 'background:#94a3b8;' : '';

        return `
            <a href="/?conv=${c.id}" id="conv-item-${c.id}"
               class="conv-card flex items-center gap-3 p-2.5 rounded-xl cursor-pointer transition-all border-l-4 ${isCurrent ? 'bg-emerald-50/90 border-emerald-600 shadow-xs' : 'border-transparent hover:bg-slate-50'}">
                <div class="w-10 h-10 rounded-full bg-emerald-100/80 text-emerald-700 flex items-center justify-center flex-shrink-0 text-lg overflow-hidden">
                    ${avatar}
                </div>
                <div class="flex-1 min-w-0">
                    <div class="flex justify-between items-baseline gap-1">
                        <h4 class="text-xs font-bold text-slate-800 truncate">${esc(name)}</h4>
                        <span class="text-[10px] flex-shrink-0">${c.pinned ? '📌' : ''}${c.muted ? '🔕' : ''}</span>
                    </div>
                    <p class="text-[11px] text-slate-500 truncate mt-0.5">${esc(subText)}</p>
                </div>
                <span id="badge-${c.id}" style="${badgeBg}" class="${unread > 0 ? '' : 'hidden'} bg-emerald-600 text-white text-[10px] font-bold min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center flex-shrink-0">${unread > 99 ? '99+' : unread}</span>
            </a>
        `;
    }

    function settingForm(convId, field, value, title, icon, active) {
        return `
            <form method="POST" action="/conversations/setting" class="m-0">
                <input type="hidden" name="conversation_id" value="${convId}">
                <input type="hidden" name="field" value="${field}">
                <input type="hidden" name="value" value="${value}">
                <button type="submit" title="${esc(title)}"
                    class="w-8 h-8 rounded-lg text-sm flex items-center justify-center cursor-pointer transition-colors ${active ? 'bg-emerald-100 text-emerald-700' : 'text-slate-400 hover:bg-slate-100'}">${icon}</button>
            </form>
        `;
    }

    // Các nút ở thanh tiêu đề khung chat: tắt thông báo, ghim, lưu trữ, thông tin nhóm / chặn
    function renderHeaderActions(meta) {
        if (!meta) return '';
        const id = meta.id;
        let html = '<div class="flex items-center gap-1">';
        html += settingForm(id, 'muted', meta.muted ? 0 : 1, meta.muted ? 'Bật lại thông báo' : 'Tắt thông báo', meta.muted ? '🔕' : '🔔', !!meta.muted);
        html += settingForm(id, 'pinned', meta.pinned ? 0 : 1, meta.pinned ? 'Bỏ ghim' : 'Ghim hội thoại', '📌', !!meta.pinned);
        html += settingForm(id, 'archived', meta.archived ? 0 : 1, meta.archived ? 'Bỏ lưu trữ' : 'Lưu trữ hội thoại', '🗄️', !!meta.archived);

        if (meta.type === 'group') {
            html += `<button type="button" onclick="openGroupInfo()" title="Thông tin & quản lý nhóm"
                        class="w-8 h-8 rounded-lg text-sm flex items-center justify-center cursor-pointer text-slate-500 hover:bg-slate-100 transition-colors">ℹ️</button>`;
        } else if (meta.other) {
            const back = '/?conv=' + id;
            if (Number(meta.other.blocked_by_me)) {
                html += `
                    <form method="POST" action="/blocks/remove" class="m-0">
                        <input type="hidden" name="user_id" value="${meta.other.id}">
                        <input type="hidden" name="back" value="${back}">
                        <button type="submit" title="Bỏ chặn người này" class="w-8 h-8 rounded-lg text-sm flex items-center justify-center cursor-pointer bg-rose-100 text-rose-600 transition-colors">✅</button>
                    </form>`;
            } else {
                html += `
                    <form method="POST" action="/blocks/add" class="m-0" onsubmit="return confirm('Chặn người này? Hai bạn sẽ bị hủy kết bạn và không thể nhắn tin cho nhau.');">
                        <input type="hidden" name="user_id" value="${meta.other.id}">
                        <input type="hidden" name="back" value="${back}">
                        <button type="submit" title="Chặn người này" class="w-8 h-8 rounded-lg text-sm flex items-center justify-center cursor-pointer text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors">🚫</button>
                    </form>`;
            }
        }
        html += '</div>';
        return html;
    }

    // Thay thế ô nhập tin nhắn khi không được phép gửi
    function renderSendBlocked(meta) {
        if (!meta || !meta.send_block_reason) return '';
        const r = meta.send_block_reason;
        let extra = '';
        if (r === 'blocked_by_me' && meta.other) {
            extra = `
                <form method="POST" action="/blocks/remove" class="m-0 inline">
                    <input type="hidden" name="user_id" value="${meta.other.id}">
                    <input type="hidden" name="back" value="/?conv=${meta.id}">
                    <button type="submit" class="ml-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3 py-1.5 rounded-lg cursor-pointer">Bỏ chặn</button>
                </form>`;
        }
        return `
            <div class="p-4 bg-slate-100 border-t border-slate-200 text-center text-xs text-slate-600 flex-shrink-0">
                ${esc(SEND_ERRORS[r])} ${extra}
            </div>`;
    }

    // Hộp thoại thông tin / quản lý nhóm
    function renderGroupModal(meta, members, addable, user) {
        const canManage = (t) => meta.is_admin && t.id !== user.id && t.id !== meta.created_by && (t.role !== 'admin' || meta.is_creator);
        const gid = meta.id;

        const memberRows = members.map(t => {
            const badge = t.id === meta.created_by
                ? '<span class="text-[10px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">👑 Chủ nhóm</span>'
                : (t.role === 'admin'
                    ? '<span class="text-[10px] font-bold bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded">Quản trị viên</span>'
                    : '');
            let actions = '';
            if (canManage(t)) {
                actions = `
                    <form method="POST" action="/groups/members/role" class="m-0">
                        <input type="hidden" name="conversation_id" value="${gid}">
                        <input type="hidden" name="user_id" value="${t.id}">
                        <input type="hidden" name="role" value="${t.role === 'admin' ? 'member' : 'admin'}">
                        <button type="submit" class="text-[10px] font-semibold text-emerald-700 hover:bg-emerald-50 px-2 py-1 rounded cursor-pointer">${t.role === 'admin' ? 'Gỡ admin' : 'Cấp admin'}</button>
                    </form>
                    <form method="POST" action="/groups/members/remove" class="m-0" onsubmit="return confirm('Xóa thành viên này khỏi nhóm?');">
                        <input type="hidden" name="conversation_id" value="${gid}">
                        <input type="hidden" name="user_id" value="${t.id}">
                        <button type="submit" class="text-[10px] font-semibold text-rose-600 hover:bg-rose-50 px-2 py-1 rounded cursor-pointer">Xóa</button>
                    </form>`;
            }
            return `
                <div class="flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-emerald-50/40">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <img src="${esc(t.avatar_url)}" class="w-8 h-8 rounded-full object-cover flex-shrink-0">
                        <div class="min-w-0">
                            <span class="text-xs font-bold text-slate-800 block truncate">${esc(t.full_name)}${t.id === user.id ? ' (Bạn)' : ''}</span>
                            ${badge}
                        </div>
                    </div>
                    <div class="flex items-center gap-1 flex-shrink-0">${actions}</div>
                </div>`;
        }).join('');

        const editForm = meta.is_admin ? `
            <form method="POST" action="/groups/update" class="space-y-2.5">
                <input type="hidden" name="conversation_id" value="${gid}">
                <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">Tên nhóm</label>
                    <input type="text" name="title" value="${esc(meta.title)}" required maxlength="100"
                        class="w-full text-xs px-3.5 py-2.5 bg-emerald-50/50 border border-emerald-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900">
                </div>
                <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">Link ảnh nhóm (để trống nếu không dùng)</label>
                    <input type="url" name="avatar_url" value="${esc(meta.avatar_url)}" placeholder="https://..."
                        class="w-full text-xs px-3.5 py-2.5 bg-emerald-50/50 border border-emerald-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900">
                </div>
                <button type="submit" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2.5 rounded-xl transition-colors shadow-sm cursor-pointer">Lưu thông tin nhóm</button>
            </form>` : `
            <div class="text-xs text-slate-500">Chỉ quản trị viên mới có thể đổi tên và ảnh nhóm.</div>`;

        const addForm = (meta.is_admin && addable.length > 0) ? `
            <form method="POST" action="/groups/members/add" class="space-y-2">
                <input type="hidden" name="conversation_id" value="${gid}">
                <label class="block text-xs font-semibold text-slate-600">Thêm thành viên (từ danh sách bạn bè)</label>
                <div class="max-h-32 overflow-y-auto space-y-1 border border-emerald-100 rounded-xl p-2 bg-emerald-50/20">
                    ${addable.map(f => `
                        <label class="flex items-center gap-2.5 p-1.5 hover:bg-emerald-100/50 rounded-lg cursor-pointer text-xs">
                            <input type="checkbox" name="user_ids" value="${f.id}" class="rounded text-emerald-600 focus:ring-emerald-500">
                            <img src="${esc(f.avatar_url)}" class="w-6 h-6 rounded-full object-cover">
                            <span class="font-medium text-slate-800 truncate">${esc(f.full_name)}</span>
                        </label>`).join('')}
                </div>
                <button type="submit" class="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs py-2 rounded-xl transition-colors cursor-pointer">➕ Thêm vào nhóm</button>
            </form>` : '';

        return `
            <div id="group-info-modal" class="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] hidden">
                <div class="bg-white rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 border border-emerald-100">
                    <div class="flex justify-between items-center border-b border-slate-100 pb-3">
                        <h3 class="font-bold text-base text-slate-800">Thông tin nhóm</h3>
                        <button type="button" onclick="closeGroupInfo()" class="text-slate-400 hover:text-slate-700 text-xl font-bold cursor-pointer">&times;</button>
                    </div>

                    ${editForm}

                    <div class="pt-2 border-t border-slate-100 space-y-1">
                        <h4 class="text-xs font-bold text-slate-500 uppercase tracking-wider">Thành viên (${members.length})</h4>
                        <div class="space-y-0.5">${memberRows}</div>
                    </div>

                    ${addForm}

                    <form method="POST" action="/groups/leave" onsubmit="return confirm('Bạn có chắc muốn rời nhóm này?');" class="pt-2 border-t border-slate-100">
                        <input type="hidden" name="conversation_id" value="${gid}">
                        <button type="submit" class="w-full text-rose-600 hover:bg-rose-50 border border-rose-200 font-bold text-xs py-2.5 rounded-xl transition-colors cursor-pointer">🚪 Rời nhóm</button>
                    </form>
                </div>
            </div>`;
    }

    // ============================================================
    // ROUTES
    // ============================================================

    // ---------- Trang Cài đặt ----------
    app.get('/settings', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        const u = req.user;
        let blocked = [];
        let pendingFriendsCount = 0;
        try {
            blocked = await q(
                `SELECT usr.id, usr.full_name, usr.email, usr.avatar_url
                 FROM blocks b JOIN users usr ON usr.id = b.blocked_id
                 WHERE b.blocker_id = ? ORDER BY b.created_at DESC`, [u.id]);
            pendingFriendsCount = await countPendingRequests(u.id);
        } catch (e) { /* hiển thị danh sách trống */ }

        const sel = (cond) => (cond ? 'selected' : '');
        const selectCls = 'text-sm px-3 py-2 bg-emerald-50/40 border border-emerald-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900';
        const row = (title, desc, control) => `
            <div class="flex items-center justify-between gap-4 py-3 border-b border-slate-100 last:border-0">
                <div class="min-w-0">
                    <div class="text-sm font-semibold text-slate-800">${title}</div>
                    <div class="text-xs text-slate-500 mt-0.5">${desc}</div>
                </div>
                <div class="flex-shrink-0">${control}</div>
            </div>`;
        const onOff = (name, val) => `
            <select name="${name}" class="${selectCls}">
                <option value="1" ${sel(val)}>Bật</option>
                <option value="0" ${sel(!val)}>Tắt</option>
            </select>`;

        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(`
            <!DOCTYPE html>
            <html lang="vi">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>GreenChat - Cài đặt</title>
                <script src="https://cdn.tailwindcss.com"></script>
                ${themeHead(u)}
                <style>body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; background-color: #f0fdf4; }</style>
            </head>
            <body class="h-screen flex overflow-hidden">
                <nav class="w-16 bg-emerald-700 flex flex-col items-center py-4 justify-between flex-shrink-0 z-30 shadow-md">
                    <div class="flex flex-col items-center gap-5 w-full">
                        <a href="/" class="w-11 h-11 rounded-2xl bg-white text-emerald-700 flex items-center justify-center font-bold text-2xl shadow-sm" title="GreenChat">🌿</a>
                        <a href="/" class="w-11 h-11 rounded-xl hover:bg-white/10 text-white/80 flex flex-col items-center justify-center text-sm transition-all" title="Tin nhắn">
                            <span class="text-lg">💬</span><span class="text-[9px] font-semibold">Chat</span>
                        </a>
                        <a href="/friends" class="relative w-11 h-11 rounded-xl hover:bg-white/10 text-white/80 flex flex-col items-center justify-center text-sm transition-all" title="Bạn bè">
                            <span class="text-lg">👥</span><span class="text-[9px] font-semibold">Bạn bè</span>
                            ${pendingFriendsCount > 0 ? `<span class="absolute -top-1 -right-1 bg-rose-500 text-white text-[9px] font-bold min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center shadow-xs">${pendingFriendsCount > 99 ? '99+' : pendingFriendsCount}</span>` : ''}
                        </a>
                        <a href="/settings" class="w-11 h-11 rounded-xl bg-white/20 text-white flex flex-col items-center justify-center text-sm transition-all" title="Cài đặt">
                            <span class="text-lg">⚙️</span><span class="text-[9px] font-semibold">Cài đặt</span>
                        </a>
                    </div>
                    <div class="flex flex-col items-center gap-4">
                        <span class="text-[9px] bg-white/20 text-white px-1.5 py-0.5 rounded font-mono">${esc(APP_VERSION)}</span>
                        <a href="/logout" title="Đăng xuất" class="text-white/80 hover:text-white p-2 text-lg">🚪</a>
                    </div>
                </nav>

                <div class="flex-1 overflow-y-auto">
                    <div class="max-w-3xl w-full mx-auto p-6 space-y-5">
                        <div class="bg-white p-5 rounded-2xl border border-emerald-100 shadow-xs flex items-center gap-3">
                            <img src="${esc(u.avatar_url)}" class="w-12 h-12 rounded-full object-cover ring-2 ring-emerald-600">
                            <div>
                                <h2 class="text-xl font-bold text-slate-800">Cài đặt</h2>
                                <p class="text-xs text-slate-500">${esc(u.full_name)} (${esc(u.email)})</p>
                            </div>
                        </div>

                        ${noticeHtml(req.query.notice).replace('mx-4 mt-3', '')}

                        ${profileUi.renderSections(u)}

                        <form method="POST" action="/settings/save" class="space-y-5">
                            <div class="bg-white p-6 rounded-2xl border border-emerald-100 shadow-sm">
                                <h3 class="text-sm font-bold text-emerald-800 uppercase tracking-wider mb-1">🔔 Thông báo</h3>
                                ${row('Âm báo tin nhắn mới', 'Phát âm thanh khi có tin nhắn mới (không áp dụng cho hội thoại đã tắt thông báo).', onOff('sound_enabled', u.sound_enabled))}
                                ${row('Số tin chưa đọc trên tiêu đề tab', 'Hiện số tin nhắn chưa đọc, ví dụ "(3) GreenChat".', onOff('title_badge', u.title_badge))}
                            </div>

                            <div class="bg-white p-6 rounded-2xl border border-emerald-100 shadow-sm">
                                <h3 class="text-sm font-bold text-emerald-800 uppercase tracking-wider mb-1">⌨️ Nhắn tin</h3>
                                ${row('Phím Enter', 'Chọn cách Enter hoạt động trong khung nhập tin nhắn.', `
                                    <select name="enter_to_send" class="${selectCls}">
                                        <option value="1" ${sel(u.enter_to_send)}>Enter để gửi, Shift+Enter xuống dòng</option>
                                        <option value="0" ${sel(!u.enter_to_send)}>Enter xuống dòng, Ctrl+Enter để gửi</option>
                                    </select>`)}
                            </div>

                            <div class="bg-white p-6 rounded-2xl border border-emerald-100 shadow-sm">
                                <h3 class="text-sm font-bold text-emerald-800 uppercase tracking-wider mb-1">🔒 Quyền riêng tư</h3>
                                ${row('Ai được nhắn tin cho bạn', 'Áp dụng khi người khác bắt đầu cuộc trò chuyện mới hoặc nhắn trong chat 1-1.', `
                                    <select name="who_can_message" class="${selectCls}">
                                        <option value="everyone" ${sel(u.who_can_message === 'everyone')}>Mọi người</option>
                                        <option value="friends" ${sel(u.who_can_message === 'friends')}>Chỉ bạn bè</option>
                                    </select>`)}
                                ${row('Ai được gửi lời kết bạn', 'Nếu chọn "Không ai", người khác không thể thêm bạn qua tìm kiếm.', `
                                    <select name="who_can_add_friend" class="${selectCls}">
                                        <option value="everyone" ${sel(u.who_can_add_friend === 'everyone')}>Mọi người</option>
                                        <option value="nobody" ${sel(u.who_can_add_friend === 'nobody')}>Không ai</option>
                                    </select>`)}
                                ${row('Hiển thị "Đang hoạt động"', 'Nếu tắt, bạn cũng sẽ không thấy trạng thái hoạt động của người khác.', onOff('show_online', u.show_online))}
                                ${row('Hiển thị "Đã xem"', 'Nếu tắt, bạn cũng sẽ không thấy người khác đã xem tin nhắn của bạn chưa.', onOff('show_seen', u.show_seen))}
                            </div>

                            <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm px-6 py-3 rounded-xl transition-colors shadow-sm cursor-pointer">
                                Lưu cài đặt
                            </button>
                        </form>

                        <div class="bg-white p-6 rounded-2xl border border-emerald-100 shadow-sm space-y-3">
                            <h3 class="text-sm font-bold text-emerald-800 uppercase tracking-wider">🚫 Người dùng đã chặn (${blocked.length})</h3>
                            ${blocked.length > 0 ? blocked.map(b => `
                                <div class="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-100">
                                    <div class="flex items-center gap-3 min-w-0">
                                        <img src="${esc(b.avatar_url)}" class="w-10 h-10 rounded-full object-cover">
                                        <div class="min-w-0">
                                            <span class="font-bold text-xs text-slate-800 block truncate">${esc(b.full_name)}</span>
                                            <span class="text-[11px] text-slate-500 block truncate">${esc(b.email)}</span>
                                        </div>
                                    </div>
                                    <form method="POST" action="/blocks/remove" class="m-0">
                                        <input type="hidden" name="user_id" value="${b.id}">
                                        <input type="hidden" name="back" value="/settings">
                                        <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3 py-1.5 rounded-lg cursor-pointer">Bỏ chặn</button>
                                    </form>
                                </div>`).join('') : '<p class="text-xs text-slate-400 italic">Bạn chưa chặn ai.</p>'}
                        </div>
                    </div>
                </div>
            </body>
            </html>
        `);
    });

    app.post('/settings/save', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        const b = req.body;
        const who = (v, allowed, def) => (allowed.includes(v) ? v : def);
        try {
            await q(
                `UPDATE users SET sound_enabled = ?, title_badge = ?, enter_to_send = ?, show_online = ?, show_seen = ?,
                        who_can_message = ?, who_can_add_friend = ? WHERE id = ?`,
                [flag(b.sound_enabled), flag(b.title_badge), flag(b.enter_to_send), flag(b.show_online), flag(b.show_seen),
                who(b.who_can_message, ['everyone', 'friends'], 'everyone'),
                who(b.who_can_add_friend, ['everyone', 'nobody'], 'everyone'),
                req.user.id]);
        } catch (e) { console.error(e); }
        res.redirect('/settings?notice=saved');
    });

    // ---------- Chặn / bỏ chặn ----------
    app.post('/blocks/add', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        const targetId = parseInt(req.body.user_id);
        const back = safeBack(req.body.back, '/friends');
        const key = back.startsWith('/friends') ? 'msg' : 'notice';
        if (!targetId || targetId === req.user.id) return res.redirect(back);
        try {
            await q('INSERT IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)', [req.user.id, targetId]);
            // Chặn thì tự hủy kết bạn
            await q('DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)',
                [req.user.id, targetId, targetId, req.user.id]);
        } catch (e) { console.error(e); }
        res.redirect(withParam(back, key, 'blocked'));
    });

    app.post('/blocks/remove', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        const targetId = parseInt(req.body.user_id);
        const back = safeBack(req.body.back, '/settings');
        const key = back.startsWith('/friends') ? 'msg' : 'notice';
        if (targetId) {
            try { await q('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?', [req.user.id, targetId]); }
            catch (e) { console.error(e); }
        }
        res.redirect(withParam(back, key, 'unblocked'));
    });

    // ---------- Tắt thông báo / ghim / lưu trữ từng hội thoại ----------
    app.post('/conversations/setting', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        const convId = parseInt(req.body.conversation_id);
        const field = req.body.field;
        const value = flag(req.body.value);
        if (!convId || !['muted', 'pinned', 'archived'].includes(field)) return res.redirect('/');
        try {
            await q(`UPDATE conversation_members SET ${field} = ? WHERE conversation_id = ? AND user_id = ?`,
                [value, convId, req.user.id]);
        } catch (e) { console.error(e); }
        // Vừa lưu trữ xong thì quay về danh sách chính
        res.redirect(field === 'archived' && value === 1 ? '/' : '/?conv=' + convId);
    });

    // ---------- Quản lý nhóm ----------
    async function loadGroup(req) {
        const convId = parseInt(req.body.conversation_id);
        const meta = await getConvMeta(req.user.id, convId);
        if (!meta || meta.type !== 'group') return null;
        return meta;
    }
    const groupBack = (convId, notice) => '/?conv=' + convId + '&notice=' + notice;

    app.post('/groups/update', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        try {
            const meta = await loadGroup(req);
            if (!meta) return res.redirect('/');
            if (!meta.is_admin) return res.redirect(groupBack(meta.id, 'no_permission'));

            const title = (req.body.title || '').trim().slice(0, 100) || meta.title;
            const avatar = (req.body.avatar_url || '').trim();
            if (avatar && !/^https?:\/\//i.test(avatar)) return res.redirect(groupBack(meta.id, 'invalid_url'));

            await q('UPDATE conversations SET title = ?, avatar_url = ? WHERE id = ?', [title, avatar, meta.id]);
            res.redirect(groupBack(meta.id, 'group_updated'));
        } catch (e) { console.error(e); res.redirect('/'); }
    });

    app.post('/groups/members/add', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        try {
            const meta = await loadGroup(req);
            if (!meta) return res.redirect('/');
            if (!meta.is_admin) return res.redirect(groupBack(meta.id, 'no_permission'));

            const ids = toIdList(req.body.user_ids).filter(id => id !== req.user.id);
            if (!ids.length) return res.redirect(groupBack(meta.id, 'nothing_selected'));

            // Chỉ cho phép thêm bạn bè đã kết bạn của admin, và không bị chặn
            const friends = await q("SELECT friend_id FROM friendships WHERE user_id = ? AND status = 'accepted' AND friend_id IN (?)", [req.user.id, ids]);
            const blocks = await q(
                'SELECT blocker_id, blocked_id FROM blocks WHERE (blocker_id = ? AND blocked_id IN (?)) OR (blocked_id = ? AND blocker_id IN (?))',
                [req.user.id, ids, req.user.id, ids]);
            const bad = new Set();
            blocks.forEach(b => { bad.add(b.blocker_id); bad.add(b.blocked_id); });
            const allowed = friends.map(f => f.friend_id).filter(id => !bad.has(id));
            if (!allowed.length) return res.redirect(groupBack(meta.id, 'nothing_selected'));

            const mx = await q('SELECT COALESCE(MAX(id), 0) AS mx FROM messages WHERE conversation_id = ?', [meta.id]);
            const rows = allowed.map(id => [meta.id, id, 'member', mx[0].mx]);
            await q('INSERT IGNORE INTO conversation_members (conversation_id, user_id, role, last_read_message_id) VALUES ?', [rows]);
            res.redirect(groupBack(meta.id, 'members_added'));
        } catch (e) { console.error(e); res.redirect('/'); }
    });

    app.post('/groups/members/remove', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        try {
            const meta = await loadGroup(req);
            if (!meta) return res.redirect('/');
            const targetId = parseInt(req.body.user_id);

            const t = await q('SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?', [meta.id, targetId]);
            const allowed = meta.is_admin && t.length > 0 && targetId !== req.user.id && targetId !== meta.created_by
                && (t[0].role !== 'admin' || meta.is_creator);
            if (!allowed) return res.redirect(groupBack(meta.id, 'no_permission'));

            await q('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?', [meta.id, targetId]);
            res.redirect(groupBack(meta.id, 'member_removed'));
        } catch (e) { console.error(e); res.redirect('/'); }
    });

    app.post('/groups/members/role', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        try {
            const meta = await loadGroup(req);
            if (!meta) return res.redirect('/');
            const targetId = parseInt(req.body.user_id);
            const newRole = req.body.role === 'admin' ? 'admin' : 'member';

            const t = await q('SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?', [meta.id, targetId]);
            const allowed = meta.is_admin && t.length > 0 && targetId !== req.user.id && targetId !== meta.created_by
                && (t[0].role !== 'admin' || meta.is_creator);
            if (!allowed) return res.redirect(groupBack(meta.id, 'no_permission'));

            await q('UPDATE conversation_members SET role = ? WHERE conversation_id = ? AND user_id = ?', [newRole, meta.id, targetId]);
            res.redirect(groupBack(meta.id, 'role_changed'));
        } catch (e) { console.error(e); res.redirect('/'); }
    });

    app.post('/groups/leave', async (req, res) => {
        if (!req.user) return res.redirect('/login');
        try {
            const meta = await loadGroup(req);
            if (!meta) return res.redirect('/');

            await q('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?', [meta.id, req.user.id]);
            const remaining = await q(
                `SELECT user_id, role FROM conversation_members WHERE conversation_id = ?
                 ORDER BY (role = 'admin') DESC, joined_at ASC, id ASC`, [meta.id]);

            if (!remaining.length) {
                // Không còn ai -> xóa luôn nhóm (kèm tin nhắn)
                await q('DELETE FROM conversations WHERE id = ?', [meta.id]);
            } else {
                // Nhóm luôn phải có ít nhất 1 admin
                if (!remaining.some(r => r.role === 'admin')) {
                    await q("UPDATE conversation_members SET role = 'admin' WHERE conversation_id = ? AND user_id = ?",
                        [meta.id, remaining[0].user_id]);
                }
                // Chủ nhóm rời đi -> chuyển quyền chủ nhóm
                if (meta.is_creator) {
                    await q('UPDATE conversations SET created_by = ? WHERE id = ?', [remaining[0].user_id, meta.id]);
                }
            }
            res.redirect('/?notice=left_group');
        } catch (e) { console.error(e); res.redirect('/'); }
    });

    // ---------- API: đếm tin chưa đọc (client gọi định kỳ) ----------
    app.get('/api/unread', async (req, res) => {
        if (!req.user) return res.status(401).json([]);
        const uid = req.user.id;
        try {
            const rows = await q(
                `SELECT cm.conversation_id, cm.muted,
                        (SELECT COUNT(*) FROM messages m
                          WHERE m.conversation_id = cm.conversation_id AND m.id > cm.last_read_message_id AND m.sender_id != ?
                            AND m.sender_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)) AS unread,
                        (SELECT MAX(m.id) FROM messages m
                          WHERE m.conversation_id = cm.conversation_id AND m.sender_id != ?
                            AND m.sender_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)) AS latest_id
                 FROM conversation_members cm WHERE cm.user_id = ?`, [uid, uid, uid, uid, uid]);
            const pendingFriends = await countPendingRequests(uid);
            res.setHeader('X-Pending-Friends', String(pendingFriends));
            res.json(rows.map(r => ({
                conversation_id: r.conversation_id,
                muted: !!r.muted,
                unread: Number(r.unread) || 0,
                latest_id: r.latest_id || 0
            })));
        } catch (e) {
            res.status(500).json([]);
        }
    });

    // ---------- Xuất các hàm dùng chung cho server.js ----------
    return {
        q, esc, themeHead, noticeHtml, getConvMeta, presenceInfo, markRead, sendMessage,
        canStartDirect, canAddFriend, isBlockedEither, countPendingRequests,
        renderConvItem, renderHeaderActions, renderSendBlocked, renderGroupModal
    };
};
