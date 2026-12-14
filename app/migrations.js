// ============================================================
// migrations.js - Tự động nâng cấp cấu trúc DB khi app khởi động.
// - Người dùng mới (DB trống): init.sql đã tạo sẵn đủ cột -> các lệnh ALTER
//   báo "cột đã tồn tại" và được bỏ qua.
// - Người dùng cũ (đã có volume mysql_data): các cột/bảng mới được thêm vào
//   mà KHÔNG mất dữ liệu.
// File này chạy lại bao nhiêu lần cũng an toàn (idempotent).
// ============================================================

const COLUMN_MIGRATIONS = [
    // ---- users ----
    { column: 'last_seen', sql: "ALTER TABLE users ADD COLUMN last_seen TIMESTAMP NULL DEFAULT NULL" },
    { column: 'sound_enabled', sql: "ALTER TABLE users ADD COLUMN sound_enabled TINYINT(1) NOT NULL DEFAULT 1" },
    { column: 'title_badge', sql: "ALTER TABLE users ADD COLUMN title_badge TINYINT(1) NOT NULL DEFAULT 1" },
    { column: 'enter_to_send', sql: "ALTER TABLE users ADD COLUMN enter_to_send TINYINT(1) NOT NULL DEFAULT 1" },
    { column: 'show_online', sql: "ALTER TABLE users ADD COLUMN show_online TINYINT(1) NOT NULL DEFAULT 1" },
    { column: 'show_seen', sql: "ALTER TABLE users ADD COLUMN show_seen TINYINT(1) NOT NULL DEFAULT 1" },
    { column: 'who_can_message', sql: "ALTER TABLE users ADD COLUMN who_can_message ENUM('everyone','friends') NOT NULL DEFAULT 'everyone'" },
    { column: 'who_can_add_friend', sql: "ALTER TABLE users ADD COLUMN who_can_add_friend ENUM('everyone','nobody') NOT NULL DEFAULT 'everyone'" },
    { column: 'theme_mode', sql: "ALTER TABLE users ADD COLUMN theme_mode ENUM('light','dark','system') NOT NULL DEFAULT 'light'" },
    { column: 'accent_color', sql: "ALTER TABLE users ADD COLUMN accent_color VARCHAR(20) NOT NULL DEFAULT 'emerald'" },
    { column: 'font_size', sql: "ALTER TABLE users ADD COLUMN font_size VARCHAR(10) NOT NULL DEFAULT 'medium'" },

    // ---- conversation_members ----
    { column: 'muted', sql: "ALTER TABLE conversation_members ADD COLUMN muted TINYINT(1) NOT NULL DEFAULT 0" },
    { column: 'pinned', sql: "ALTER TABLE conversation_members ADD COLUMN pinned TINYINT(1) NOT NULL DEFAULT 0" },
    { column: 'archived', sql: "ALTER TABLE conversation_members ADD COLUMN archived TINYINT(1) NOT NULL DEFAULT 0" },
    {
        column: 'role',
        sql: "ALTER TABLE conversation_members ADD COLUMN role ENUM('admin','member') NOT NULL DEFAULT 'member'",
        // Nhóm cũ: người tạo nhóm trở thành admin
        backfill: "UPDATE conversation_members cm JOIN conversations c ON c.id = cm.conversation_id AND c.type = 'group' SET cm.role = 'admin' WHERE cm.user_id = c.created_by"
    },
    {
        column: 'last_read_message_id',
        sql: "ALTER TABLE conversation_members ADD COLUMN last_read_message_id INT NOT NULL DEFAULT 0",
        // Tin nhắn cũ coi như đã đọc, tránh hiện hàng loạt "chưa đọc" sau khi nâng cấp
        backfill: "UPDATE conversation_members cm SET cm.last_read_message_id = COALESCE((SELECT MAX(m.id) FROM messages m WHERE m.conversation_id = cm.conversation_id), 0)"
    }
];

const TABLE_MIGRATIONS = [
    `CREATE TABLE IF NOT EXISTS blocks (
        id INT AUTO_INCREMENT PRIMARY KEY,
        blocker_id INT NOT NULL,
        blocked_id INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY unique_block (blocker_id, blocked_id),
        FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    "UPDATE friendships SET status = 'accepted' WHERE status IS NULL",
    "ALTER TABLE friendships MODIFY COLUMN status ENUM('pending', 'accepted') NOT NULL DEFAULT 'pending'"
];

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function applyAll(pool) {
    const p = pool.promise();

    for (const sql of TABLE_MIGRATIONS) {
        await p.query(sql);
    }

    for (const m of COLUMN_MIGRATIONS) {
        try {
            await p.query(m.sql);
            console.log(`[migration] Đã thêm cột: ${m.column}`);
            if (m.backfill) await p.query(m.backfill);
        } catch (err) {
            // ER_DUP_FIELDNAME = cột đã tồn tại -> bỏ qua
            if (err.code !== 'ER_DUP_FIELDNAME') throw err;
        }
    }
}

// Thử lại nếu MySQL chưa sẵn sàng (vừa khởi động container)
async function runMigrations(pool, maxRetries = 15) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            await applyAll(pool);
            console.log('[migration] Cơ sở dữ liệu đã sẵn sàng.');
            return;
        } catch (err) {
            const retryable = ['ECONNREFUSED', 'ENOTFOUND', 'PROTOCOL_CONNECTION_LOST', 'ETIMEDOUT', 'ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR', 'ER_NO_SUCH_TABLE'];
            if (attempt === maxRetries || !retryable.includes(err.code)) throw err;
            console.log(`[migration] DB chưa sẵn sàng (${err.code}), thử lại ${attempt}/${maxRetries}...`);
            await sleep(3000);
        }
    }
}

module.exports = { runMigrations };
