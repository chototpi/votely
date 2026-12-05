const express = require("express");
const mysql = require("mysql2");
const bcrypt = require("bcryptjs");
const StellarSdk = require("stellar-sdk");
const { createHash, createHmac, timingSafeEqual } = require("crypto");
const app = express();

const DBPASS = process.env.DBPASS;
const VOTELY_API_KEY = process.env.VOTELY_API_KEY;
const GOLDMINER_API_KEY = process.env.GOLDMINER_API_KEY;
const GOLDMINER_SEND_API_URL = process.env.GOLDMINER_SEND_API_URL;
const GOLDMINER_SEND_ADMIN_TOKEN = process.env.GOLDMINER_SEND_ADMIN_TOKEN;
const GOLDMINER_SEND_ID_BASE = 8000000;
const VOTELY_SERVICE_SECRET = process.env.VOTELY_SERVICE_SECRET;
const VOTELY_SIGNATURE_MAX_AGE_MS = 5 * 60 * 1000;
const VOTELY_PI_API_BASE = "https://api.minepi.com/v2";
const VOTELY_VT_PACKAGES = Object.freeze({
  "vt-100": { amountPi: 1, vtAmount: 100 },
  "vt-500": { amountPi: 5, vtAmount: 500 },
  "vt-1000": { amountPi: 10, vtAmount: 1000 }
});

app.use(express.json());
// ========================================
// CORS - MOBILE WORLD
// ========================================

const allowedOrigins = [
  "https://mw-alpha.vercel.app",
	"https://payofpi.click",
  "https://vn.payofpi.click",
  "https://chototpi.site",
  "https://testnet.chototpi.site",
  "https://payofpi2196.pinet.com",
	"https://votely-five.vercel.app",
  "https://goldminer-kappa.vercel.app",
];

app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }

  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS"
  );

  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

app.use(express.json());
function getVotelyEndpoint(req) {
  return req.originalUrl.replace(/^\/register-backend/, "");
}

function verifyVotelyServiceRequest(req, res, next) {
  if (!VOTELY_SERVICE_SECRET) {
    console.error("VOTELY_SERVICE_SECRET is not configured");
    return res.status(503).json({
      success: false,
      error: "Votely service is not configured"
    });
  }

  const timestamp = req.get("X-Votely-Timestamp");
  const requestId = req.get("X-Votely-Request-Id");
  const signature = req.get("X-Votely-Signature");
  const userUid = req.get("X-Votely-User-Uid") || "";

  if (
    !timestamp ||
    !requestId ||
    !signature ||
    !/^\d{13}$/.test(timestamp) ||
    requestId.length > 100 ||
    userUid.length > 255 ||
    !/^[a-f0-9]{64}$/i.test(signature)
  ) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  if (Math.abs(Date.now() - Number(timestamp)) > VOTELY_SIGNATURE_MAX_AGE_MS) {
    return res.status(401).json({ success: false, error: "Expired request" });
  }

  const bodyHash = createHash("sha256")
    .update(JSON.stringify(req.body || {}))
    .digest("hex");
  const signaturePayload = [
    req.method,
    getVotelyEndpoint(req),
    timestamp,
    requestId,
    bodyHash,
    userUid
  ].join("\n");
  const expectedSignature = createHmac("sha256", VOTELY_SERVICE_SECRET)
    .update(signaturePayload)
    .digest();
  const receivedSignature = Buffer.from(signature, "hex");

  if (
    receivedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(receivedSignature, expectedSignature)
  ) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  req.votelyUserUid = userUid;
  next();
}

const votelyRateLimitStore = new Map();

function limitVotelyRequests(maxRequests, windowMs, getKey) {
  return (req, res, next) => {
    const now = Date.now();
    const key = getKey(req);
    const entry = votelyRateLimitStore.get(key);

    if (!entry || entry.resetAt <= now) {
      votelyRateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= maxRequests) {
      res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ success: false, error: "Too many requests" });
    }

    entry.count += 1;
    next();
  };
}

setInterval(() => {
  const now = Date.now();

  for (const [key, entry] of votelyRateLimitStore) {
    if (entry.resetAt <= now) votelyRateLimitStore.delete(key);
  }
}, 60 * 1000).unref();


const db = mysql.createPool({
  host: "localhost",
  user: "h6c7d2f7b2_account",
  password: DBPASS,
  database: "h6c7d2f7b2_account",

  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,

  enableKeepAlive: true,
  keepAliveInitialDelay: 0
});

// Dùng chung pool cho các API register và Mobile World
const connection = db;

// Kiểm tra kết nối khi khởi động
db.getConnection((err, conn) => {
  if (err) {
    console.error("❌ MySQL connection error:", err);
    return;
  }

  console.log("✅ MySQL connection pool connected");
  conn.release();
});

// Theo dõi các kết nối mới trong pool
db.on("connection", (conn) => {
  console.log("MySQL connection established:", conn.threadId);
});

async function votelyPiRequest(path, options = {}) {
  if (!VOTELY_API_KEY) {
    const error = new Error("VOTELY_API_KEY is not configured");
    error.statusCode = 503;
    throw error;
  }

  const response = await fetch(`${VOTELY_PI_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Key ${VOTELY_API_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(15000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      typeof data.error === "string" ? data.error : `Pi Platform API returned HTTP ${response.status}`
    );
    error.statusCode = response.status;
    error.piResponse = data;
    throw error;
  }
  return data;
}

async function verifyVotelyPiAccessToken(accessToken, expectedUid) {
  if (!accessToken || typeof accessToken !== "string" || accessToken.length > 4096) {
    const error = new Error("Invalid Pi access token");
    error.statusCode = 401;
    throw error;
  }

  const response = await fetch(`${VOTELY_PI_API_BASE}/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10000)
  });

  const data = await response.json().catch(() => ({}));
  const piUser = data.user || data;
  if (!response.ok || !piUser.uid || String(piUser.uid) !== String(expectedUid)) {
    const error = new Error("Pi account verification failed");
    error.statusCode = 401;
    throw error;
  }
  return piUser;
}

async function getActiveVotelyUser(uid) {
  const [rows] = await votelyDb.query(
    `SELECT id, uid, username, status
     FROM votely_users
     WHERE uid = ?
     LIMIT 1`,
    [uid]
  );

  if (!rows.length) {
    const error = new Error("Votely account not found. Please sign in again.");
    error.statusCode = 404;
    throw error;
  }
  if (rows[0].status !== "active") {
    const error = new Error("Votely account is suspended");
    error.statusCode = 403;
    throw error;
  }
  return rows[0];
}

function validateVotelyPiPayment(payment, paymentId, uid, packageId) {
  const pack = VOTELY_VT_PACKAGES[packageId];
  if (!pack) return false;

  const metadata = payment && payment.metadata && typeof payment.metadata === "object"
    ? payment.metadata
    : {};

  return Boolean(
    payment &&
    payment.identifier === paymentId &&
    String(payment.user_uid) === String(uid) &&
    Number(payment.amount) === pack.amountPi &&
    metadata.app === "votely" &&
    metadata.purpose === "vt_purchase" &&
    metadata.packageId === packageId &&
    Number(metadata.vtAmount) === pack.vtAmount &&
    String(metadata.buyerUid) === String(uid) &&
    payment.direction === "user_to_app" &&
    !payment.status?.cancelled &&
    !payment.status?.user_cancelled
  );
}

function sendVotelyApiError(res, error, fallback) {
  const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  if (status >= 500) {
    console.error("[Votely Pi integration] Request failed:", error);
  }
  return res.status(status).json({
    success: false,
    error: status >= 500 ? fallback : (error.message || fallback)
  });
}

// API Đăng ký
app.post("/register-backend/api/register", async (req, res) => {
    const { username, uid, password } = req.body;

    if (!username || !uid || !password) {
        return res.status(400).json({ message: "Thiếu thông tin." });
    }

    try {
        const password_hash = await bcrypt.hash(password, 10);

        const sql = "INSERT INTO users (username, uid, password_hash, created_at) VALUES (?, ?, ?, NOW())";
        connection.query(sql, [username, uid, password_hash], (err, result) => {
            if (err) {
                if (err.code === "ER_DUP_ENTRY") {
                    return res.status(400).json({ message: "Tài khoản đã tồn tại." });
                }
                console.error("❌ Lỗi khi tạo user:", err);
                return res.status(500).json({ message: "Lỗi máy chủ khi tạo tài khoản." });
            }

            res.json({ success: true, message: "✅ Tạo tài khoản thành công!" });
        });
    } catch (error) {
        console.error("❌ Lỗi khi hash mật khẩu:", error);
        res.status(500).json({ message: "Không thể tạo tài khoản." });
    }
});

// API Đăng nhập
app.post("/register-backend/api/login", (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ success: false, message: "Thiếu thông tin." });
    }

    const sql = "SELECT * FROM users WHERE username = ?";
    connection.query(sql, [username], (err, results) => {
        if (err) {
            console.error("❌ Lỗi truy vấn:", err);
            return res.status(500).json({ success: false, message: "Lỗi truy vấn cơ sở dữ liệu." });
        }

        if (results.length === 0) {
            return res.status(401).json({ success: false, message: "Tài khoản không tồn tại." });
        }

        const user = results[0];
        const isValid = bcrypt.compareSync(password, user.password_hash);

        if (!isValid) {
            return res.status(401).json({ success: false, message: "Sai mật khẩu." });
        }

        res.json({ success: true, username: user.username, message: "Đăng nhập thành công!" });
    });
});

//API Đổi mật khẩu
app.post("/register-backend/api/change-password", (req, res) => {
  const { username, newPassword } = req.body;

  if (!username || !newPassword) {
    return res.status(400).json({ success: false, message: "Thiếu thông tin." });
  }

  const checkSql = "SELECT * FROM users WHERE LOWER(username) = LOWER(?)";
  connection.query(checkSql, [username], (err, results) => {
    if (err) return res.status(500).json({ success: false, message: "Lỗi truy vấn." });

    if (results.length === 0) {
      return res.status(404).json({ success: false, message: "Không tìm thấy tài khoản." });
    }

    const hashedPassword = bcrypt.hashSync(newPassword, 10);
    const updateSql = "UPDATE users SET password_hash = ? WHERE LOWER(username) = LOWER(?)";

    connection.query(updateSql, [hashedPassword, username], (err2) => {
      if (err2) return res.status(500).json({ success: false, message: "Lỗi cập nhật mật khẩu." });
      return res.json({ success: true, message: "Cập nhật thành công!" });
    });
  });
});

//Lưu username mối lần người dùng login
app.post('/register-backend/api/pi-login', (req, res) => {
  const { username } = req.body;
  if (!username) {
    return res.status(400).json({ message: 'Thiếu username' });
  }

  // Lưu username vào bảng logins
  connection.query(
    "INSERT IGNORE INTO logins (username) VALUES (?)",
    [username],
    (err) => {
      if (err) {
        console.error('Lỗi khi lưu username:', err);
        return res.status(500).json({ message: 'Lỗi server khi lưu login' });
      }
      res.json({ message: 'Đăng nhập thành công & đã lưu username' });
    }
  );
});

// ✅ API kiểm tra quyền admin từ username và uid
app.post("/register-backend/api/is-admin", (req, res) => {
  const { username, uid } = req.body;

  if (!username || !uid) {
    return res.status(400).json({ success: false, message: "Thiếu username hoặc uid." });
  }

  const sql = "SELECT * FROM admins WHERE username = ? AND uid = ?";
  connection.query(sql, [username, uid], (err, results) => {
    if (err) {
      console.error("❌ Lỗi truy vấn bảng admins:", err);
      return res.status(500).json({ success: false, message: "Lỗi truy vấn cơ sở dữ liệu." });
    }

    if (results.length > 0) {
      return res.json({ success: true, message: "Người dùng là admin." });
    } else {
      return res.status(403).json({ success: false, message: "Bạn không có quyền truy cập admin." });
    }
  });
});

// ✅ Upload avatar (base64)
app.post("/register-backend/api/upload-avata", express.json({ limit: "5mb" }), (req, res) => {
  const { uid, username, avatar } = req.body;

  // ⚠️ Kiểm tra đầu vào
  if (!uid || !username || !avatar) {
    return res.status(400).json({
      success: false,
      error: "Thiếu UID, username hoặc avatar."
    });
  }

  const sql = `
    INSERT INTO users (uid, username, avatar)
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE avatar = VALUES(avatar)
  `;

  connection.query(sql, [uid, username, avatar], (err, result) => {
    if (err) {
      console.error("❌ Lỗi SQL khi lưu avatar:", err);
      return res.status(500).json({
        success: false,
        error: "Lỗi máy chủ khi lưu avatar."
      });
    }

    console.log(`✅ Avatar đã lưu cho user: ${username} (affectedRows=${result.affectedRows})`);

    res.json({
      success: true,
      message:
        result.affectedRows === 1
          ? "Đã thêm mới avatar."
          : "Đã cập nhật avatar."
    });
  });
});

// ✅ Lấy avatar theo username
app.get("/register-backend/api/get-avata/:username", (req, res) => {
  const { username } = req.params;

  if (!username) {
    return res.status(400).json({
      success: false,
      error: "Thiếu tên người dùng (username).",
    });
  }

  const sql = "SELECT avatar FROM users WHERE username = ? LIMIT 1";

  connection.query(sql, [username], (err, results) => {
    if (err) {
      console.error("❌ Lỗi SQL khi lấy avatar:", err);
      return res.status(500).json({
        success: false,
        error: "Lỗi máy chủ khi truy vấn avatar.",
      });
    }

    // 🟣 Nếu không có kết quả hoặc avatar rỗng → dùng ảnh mặc định
    if (!results.length || !results[0].avatar) {
      console.log(`ℹ️ User ${username} chưa có avatar → dùng mặc định`);
      return res.json({
        success: true,
        avatar: "/logo.jpg", // ✅ đường dẫn tĩnh tương thích với frontend
      });
    }

    // ✅ Nếu có avatar Base64 → trả thẳng cho frontend
    const avatarData = results[0].avatar;

    // Nếu ảnh không ở dạng Base64, kiểm tra xem có phải là đường dẫn file tĩnh
    if (avatarData.startsWith("/uploads/")) {
      return res.json({
        success: true,
        avatar: avatarData,
      });
    }

    // ✅ Trường hợp mặc định (lưu dạng Base64)
    res.json({
      success: true,
      avatar: avatarData,
    });
  });
});

// =====================================================
// VOTELY - MYSQL CONNECTION POOL
// =====================================================

const votelyDb = mysql.createPool({
    host: "localhost",
    user: "h6c7d2f7b2_account",
    password: DBPASS,
    database: "h6c7d2f7b2_account",
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0
}).promise();

// =====================================================
// GOLD MINER - MAINNET BOOSTER PAYMENTS (official Pi SDK)
// =====================================================
const GOLDMINER_BOOSTERS = Object.freeze({
  time_15s: { amountPi: 0.1, label: "+15 Seconds" },
  gold_x2: { amountPi: 0.1, label: "2x Gold Rewards" },
  bomb_1: { amountPi: 0.1, label: "+1 Bomb" }
});

async function goldMinerPiRequest(path, options = {}) {
  if (!GOLDMINER_API_KEY) {
    const error = new Error("GOLDMINER_API_KEY is not configured");
    error.statusCode = 503;
    throw error;
  }

  const response = await fetch(`${VOTELY_PI_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Key ${GOLDMINER_API_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(15000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      typeof data.error === "string" ? data.error : `Pi Platform API returned HTTP ${response.status}`
    );
    error.statusCode = response.status;
    error.piResponse = data;
    throw error;
  }
  return data;
}

async function verifyGoldMinerAccessToken(accessToken) {
  if (typeof accessToken !== "string" || !accessToken || accessToken.length > 4096) {
    const error = new Error("Invalid Pi access token");
    error.statusCode = 401;
    throw error;
  }
  const response = await fetch(`${VOTELY_PI_API_BASE}/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10000)
  });
  const data = await response.json().catch(() => ({}));
  const piUser = data.user || data;
  if (!response.ok || !piUser.uid) {
    const error = new Error("Pi account verification failed");
    error.statusCode = 401;
    throw error;
  }
  return piUser;
}

function validateGoldMinerPayment(payment, paymentId, uid, boosterType) {
  const booster = GOLDMINER_BOOSTERS[boosterType];
  const metadata = payment && payment.metadata && typeof payment.metadata === "object"
    ? payment.metadata : {};
  return Boolean(
    booster && payment && payment.identifier === paymentId &&
    String(payment.user_uid) === String(uid) &&
    Number(payment.amount) === booster.amountPi &&
    payment.direction === "user_to_app" &&
    metadata.app === "goldminer" && metadata.purpose === "booster_purchase" &&
    metadata.boosterType === boosterType && String(metadata.buyerUid) === String(uid) &&
    !payment.status?.cancelled && !payment.status?.user_cancelled
  );
}

function sendGoldMinerError(res, error, fallback) {
  const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  if (status >= 500) console.error("[Gold Miner]", error);
  return res.status(status).json({ success: false, error: status >= 500 ? fallback : error.message || fallback });
}


// =====================================================
// GOLD MINER - DAILY PLAY QUOTA & EXTRA PLAY PURCHASES
// =====================================================
const GOLDMINER_FREE_PLAYS_PER_DAY = 10;
const GOLDMINER_EXTRA_PLAY_PRICE_PI = 0.1;

function goldMinerPlayDayKey(now = new Date()) {
  const local = new Date(now.getTime() + 7 * 3600000);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}-${String(local.getUTCDate()).padStart(2, "0")}`;
}

function goldMinerPlayStatusShape(freeUsed, bonusAvailable) {
  return {
    freeLimit: GOLDMINER_FREE_PLAYS_PER_DAY,
    freeUsed: Math.min(GOLDMINER_FREE_PLAYS_PER_DAY, Number(freeUsed) || 0),
    freeRemaining: Math.max(0, GOLDMINER_FREE_PLAYS_PER_DAY - (Number(freeUsed) || 0)),
    bonusAvailable: Number(bonusAvailable) || 0,
    resetTimezone: "Asia/Ho_Chi_Minh"
  };
}

async function getGoldMinerPlayStatus(uid, dayKey, executor = votelyDb) {
  const [dailyRows] = await executor.query(
    `SELECT free_used FROM goldminer_play_daily WHERE uid = ? AND day_key = ? LIMIT 1`,
    [String(uid), dayKey]
  );
  const [creditRows] = await executor.query(
    `SELECT COUNT(*) AS available FROM goldminer_play_credits WHERE uid = ? AND status = 'available'`,
    [String(uid)]
  );
  return goldMinerPlayStatusShape(dailyRows[0]?.free_used || 0, creditRows[0]?.available || 0);
}

// Record a completed Pi rewarded ad and grant exactly one extra play.
// Uses the same six-per-day quota as Booster rewarded ads.
app.post("/register-backend/api/goldminer/plays/reward-ad", limitVotelyRequests(20, 60 * 60 * 1000, (req) => `goldminer-play-ad:${req.ip || req.socket.remoteAddress}`), async (req, res) => {
  const { requestId, adId } = req.body || {};
  if (typeof requestId !== "string" || !/^[a-f0-9-]{36}$/i.test(requestId) ||
      (adId != null && (typeof adId !== "string" || adId.length > 191))) {
    return res.status(400).json({ success: false, error: "Invalid rewarded ad details" });
  }
  let conn;
  let lockName;
  let lockAcquired = false;
  try {
    const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
    const uid = String(piUser.uid);
    const username = String(piUser.username || "Miner").slice(0, 64);
    conn = await votelyDb.getConnection();
    lockName = `gm_ad_${createHash("sha256").update(uid).digest("hex").slice(0, 48)}`;
    const [lockRows] = await conn.query("SELECT GET_LOCK(?, 5) AS acquired", [lockName]);
    lockAcquired = Number(lockRows?.[0]?.acquired) === 1;
    if (!lockAcquired) return res.status(503).json({ success: false, error: "Unable to reserve ad quota. Please retry." });

    const [existing] = await conn.query(`SELECT id FROM goldminer_play_ad_rewards WHERE request_id = ? LIMIT 1`, [requestId]);
    if (existing.length) {
      const status = await getGoldMinerPlayStatus(uid, goldMinerPlayDayKey(), conn);
      return res.json({ success: true, granted: true, duplicate: true, canPlay: status.freeRemaining > 0 || status.bonusAvailable > 0, ...status });
    }
    const bounds = goldMinerAdDayBounds();
    const [countRows] = await conn.query(
      `SELECT
         (SELECT COUNT(*) FROM goldminer_ad_logs WHERE uid = ? AND provider = 'pi_network' AND status = 'approved' AND created_at >= ? AND created_at < ?) +
         (SELECT COUNT(*) FROM goldminer_play_ad_rewards WHERE uid = ? AND created_at >= ? AND created_at < ?) AS watched`,
      [uid, goldMinerAdSqlUtc(bounds.start), goldMinerAdSqlUtc(bounds.end), uid, goldMinerAdSqlUtc(bounds.start), goldMinerAdSqlUtc(bounds.end)]
    );
    if (Number(countRows?.[0]?.watched || 0) >= GOLDMINER_DAILY_AD_LIMIT) {
      return res.status(429).json({ success: false, error: "Daily rewarded ad limit reached" });
    }
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO goldminer_play_ad_rewards (uid, username, request_id, ad_id, created_at)
       VALUES (?, ?, ?, ?, UTC_TIMESTAMP())`,
      [uid, username, requestId, adId || null]
    );
    await conn.query(
      `INSERT INTO goldminer_play_credits (uid, source, reference_id, status) VALUES (?, 'ad', ?, 'available')`,
      [uid, requestId]
    );
    await conn.commit();
    const status = await getGoldMinerPlayStatus(uid, goldMinerPlayDayKey());
    return res.json({ success: true, granted: true, canPlay: status.freeRemaining > 0 || status.bonusAvailable > 0, ...status });
  } catch (error) {
    if (conn) { try { await conn.rollback(); } catch (_) {} }
    if (error?.code === "ER_DUP_ENTRY") {
      try {
        const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
        const status = await getGoldMinerPlayStatus(String(piUser.uid), goldMinerPlayDayKey());
        return res.json({ success: true, granted: true, duplicate: true, canPlay: status.freeRemaining > 0 || status.bonusAvailable > 0, ...status });
      } catch (_) {}
    }
    return sendGoldMinerError(res, error, "Unable to grant rewarded play");
  } finally {
    if (conn && lockAcquired) { try { await conn.query("SELECT RELEASE_LOCK(?)", [lockName]); } catch (_) {} }
    if (conn) conn.release();
  }
});

app.post("/register-backend/api/goldminer/plays/status", limitVotelyRequests(60, 60 * 1000, (req) => `goldminer-play-status:${req.ip || req.socket.remoteAddress}`), async (req, res) => {
  try {
    const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
    const dayKey = goldMinerPlayDayKey();
    const status = await getGoldMinerPlayStatus(piUser.uid, dayKey);
    return res.json({ success: true, dayKey, ...status, canPlay: status.freeRemaining > 0 || status.bonusAvailable > 0 });
  } catch (error) {
    return sendGoldMinerError(res, error, "Unable to load play allowance");
  }
});

// A play is consumed atomically on the server. Repeated run IDs are idempotent.
app.post("/register-backend/api/goldminer/plays/start", limitVotelyRequests(30, 60 * 1000, (req) => `goldminer-play-start:${req.ip || req.socket.remoteAddress}`), async (req, res) => {
  const { runId } = req.body || {};
  if (typeof runId !== "string" || !/^[a-z0-9_-]{12,64}$/i.test(runId)) {
    return res.status(400).json({ success: false, error: "Invalid game run ID" });
  }
  let conn;
  try {
    const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
    const uid = String(piUser.uid);
    const dayKey = goldMinerPlayDayKey();
    conn = await votelyDb.getConnection();
    await conn.beginTransaction();
    // Progress is tied to the Vietnam calendar day, independently of the play quota.
    await conn.query(
      `INSERT INTO goldminer_progress (uid, day_key, current_level, updated_at)
       VALUES (?, ?, 1, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE
         current_level = IF(day_key = VALUES(day_key), current_level, 1),
         updated_at = IF(day_key = VALUES(day_key), updated_at, UTC_TIMESTAMP()),
         day_key = VALUES(day_key)`,
      [uid, dayKey]
    );
    const [progressRows] = await conn.query(
      `SELECT current_level FROM goldminer_progress WHERE uid = ? AND day_key = ? FOR UPDATE`,
      [uid, dayKey]
    );
    const currentLevel = Math.max(1, Number(progressRows[0]?.current_level || 1));
    const [existingRuns] = await conn.query(
      `SELECT id, play_source FROM goldminer_play_runs WHERE uid = ? AND run_id = ? LIMIT 1 FOR UPDATE`,
      [uid, runId]
    );
    if (existingRuns.length) {
      const status = await getGoldMinerPlayStatus(uid, dayKey, conn);
      await conn.commit();
      return res.json({ success: true, duplicate: true, source: existingRuns[0].play_source, dayKey, currentLevel, ...status });
    }
    await conn.query(
      `INSERT IGNORE INTO goldminer_play_daily (uid, day_key, free_used) VALUES (?, ?, 0)`,
      [uid, dayKey]
    );
    const [dailyRows] = await conn.query(
      `SELECT free_used FROM goldminer_play_daily WHERE uid = ? AND day_key = ? FOR UPDATE`,
      [uid, dayKey]
    );
    let source = "free";
    if (Number(dailyRows[0]?.free_used || 0) < GOLDMINER_FREE_PLAYS_PER_DAY) {
      await conn.query(
        `UPDATE goldminer_play_daily SET free_used = free_used + 1 WHERE uid = ? AND day_key = ?`,
        [uid, dayKey]
      );
    } else {
      const [credits] = await conn.query(
        `SELECT id FROM goldminer_play_credits WHERE uid = ? AND status = 'available' ORDER BY id ASC LIMIT 1 FOR UPDATE`,
        [uid]
      );
      if (!credits.length) {
        await conn.rollback();
        const status = await getGoldMinerPlayStatus(uid, dayKey);
        return res.status(409).json({ success: false, code: "NO_PLAYS_REMAINING", error: "No plays remaining. Watch a rewarded ad or pay 0.1 Pi for one more play.", dayKey, ...status });
      }
      source = "credit";
      await conn.query(
        `UPDATE goldminer_play_credits SET status = 'used', used_run_id = ?, used_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'available'`,
        [runId, credits[0].id]
      );
    }
    await conn.query(
      `INSERT INTO goldminer_play_runs (uid, run_id, day_key, play_source) VALUES (?, ?, ?, ?)`,
      [uid, runId, dayKey, source]
    );
    const status = await getGoldMinerPlayStatus(uid, dayKey, conn);
    await conn.commit();
    return res.json({ success: true, source, dayKey, currentLevel, ...status });
  } catch (error) {
    if (conn) { try { await conn.rollback(); } catch (_) {} }
    if (error?.code === "ER_DUP_ENTRY") {
      try {
        const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
        const duplicateDayKey = goldMinerPlayDayKey();
        const [progressRows] = await votelyDb.query(
          `SELECT current_level FROM goldminer_progress WHERE uid = ? AND day_key = ? LIMIT 1`,
          [String(piUser.uid), duplicateDayKey]
        );
        const status = await getGoldMinerPlayStatus(piUser.uid, duplicateDayKey);
        return res.json({ success: true, duplicate: true, dayKey: duplicateDayKey,
          currentLevel: Math.max(1, Number(progressRows[0]?.current_level || 1)), ...status });
      } catch (_) {}
    }
    return sendGoldMinerError(res, error, "Unable to start game");
  } finally {
    if (conn) conn.release();
  }
});

// Save each cleared level. The server only accepts the next sequential level,
// preventing clients from arbitrarily jumping the persisted progression forward.
app.post("/register-backend/api/goldminer/plays/progress/complete",
  limitVotelyRequests(120, 60 * 1000, (req) => `goldminer-progress:${req.ip || req.socket.remoteAddress}`),
  async (req, res) => {
    const completedLevel = Number(req.body?.completedLevel);
    if (!Number.isInteger(completedLevel) || completedLevel < 1 || completedLevel >= 1000) {
      return res.status(400).json({ success: false, error: "Invalid completed level" });
    }
    let conn;
    try {
      const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
      const uid = String(piUser.uid);
      const dayKey = goldMinerPlayDayKey();
      conn = await votelyDb.getConnection();
      await conn.beginTransaction();
      await conn.query(
        `INSERT INTO goldminer_progress (uid, day_key, current_level, updated_at)
         VALUES (?, ?, 1, UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE
           current_level = IF(day_key = VALUES(day_key), current_level, 1),
           updated_at = IF(day_key = VALUES(day_key), updated_at, UTC_TIMESTAMP()),
           day_key = VALUES(day_key)`,
        [uid, dayKey]
      );
      const [rows] = await conn.query(
        `SELECT current_level FROM goldminer_progress WHERE uid = ? AND day_key = ? FOR UPDATE`,
        [uid, dayKey]
      );
      const currentLevel = Math.max(1, Number(rows[0]?.current_level || 1));
      if (currentLevel === completedLevel) {
        await conn.query(
          `UPDATE goldminer_progress SET current_level = ?, updated_at = UTC_TIMESTAMP()
           WHERE uid = ? AND day_key = ?`,
          [completedLevel + 1, uid, dayKey]
        );
        await conn.commit();
        return res.json({ success: true, dayKey, currentLevel: completedLevel + 1, advanced: true });
      }
      if (currentLevel === completedLevel + 1) {
        await conn.commit();
        return res.json({ success: true, dayKey, currentLevel, advanced: false, duplicate: true });
      }
      await conn.rollback();
      return res.status(409).json({ success: false, error: "Level progression is out of sequence", dayKey, currentLevel });
    } catch (error) {
      if (conn) { try { await conn.rollback(); } catch (_) {} }
      return sendGoldMinerError(res, error, "Unable to save level progress");
    } finally {
      if (conn) conn.release();
    }
  }
);

app.post("/register-backend/api/goldminer/plays/approve", limitVotelyRequests(30, 60 * 1000, (req) => `goldminer-play-approve:${req.ip || req.socket.remoteAddress}`), async (req, res) => {
  const { paymentId } = req.body || {};
  if (typeof paymentId !== "string" || !paymentId.trim() || paymentId.length > 191) {
    return res.status(400).json({ success: false, error: "Invalid play purchase payment ID" });
  }
  try {
    const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
    const payment = await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
    const metadata = payment?.metadata && typeof payment.metadata === "object" ? payment.metadata : {};
    const valid = payment?.identifier === paymentId && String(payment.user_uid) === String(piUser.uid) &&
      Number(payment.amount) === GOLDMINER_EXTRA_PLAY_PRICE_PI && payment.direction === "user_to_app" &&
      metadata.app === "goldminer" && metadata.purpose === "extra_play_purchase" &&
      String(metadata.buyerUid) === String(piUser.uid) && !payment.status?.cancelled && !payment.status?.user_cancelled;
    if (!valid) return res.status(400).json({ success: false, error: "Pi payment does not match an extra play purchase" });
    const [existing] = await votelyDb.query(
      `SELECT uid, status FROM goldminer_play_transactions WHERE payment_id = ? LIMIT 1`, [paymentId]
    );
    if (existing.length && String(existing[0].uid) !== String(piUser.uid)) {
      return res.status(409).json({ success: false, error: "Payment ID is already linked to another account" });
    }
    if (!existing.length) {
      await votelyDb.query(
        `INSERT INTO goldminer_play_transactions (uid, username, payment_id, amount_pi, status, pi_metadata) VALUES (?, ?, ?, 0.1, 'pending', ?)`,
        [piUser.uid, piUser.username || "Miner", paymentId, JSON.stringify(metadata)]
      );
    }
    if (payment.status?.developer_completed) return res.status(409).json({ success: false, error: "Payment is already completed; retry completion recovery" });
    if (!payment.status?.developer_approved) {
      await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}/approve`, { method: "POST", body: JSON.stringify({}) });
    }
    await votelyDb.query(
      `UPDATE goldminer_play_transactions SET status = 'approved', approved_at = COALESCE(approved_at, UTC_TIMESTAMP()) WHERE payment_id = ? AND status IN ('pending','approved')`,
      [paymentId]
    );
    return res.json({ success: true, approved: true });
  } catch (error) {
    return sendGoldMinerError(res, error, "Unable to approve extra play payment");
  }
});

app.post("/register-backend/api/goldminer/plays/complete", limitVotelyRequests(30, 60 * 1000, (req) => `goldminer-play-complete:${req.ip || req.socket.remoteAddress}`), async (req, res) => {
  const { paymentId, txid } = req.body || {};
  if (typeof paymentId !== "string" || !paymentId.trim() || paymentId.length > 191 || typeof txid !== "string" || !txid.trim() || txid.length > 191) {
    return res.status(400).json({ success: false, error: "Invalid extra play completion request" });
  }
  let conn;
  try {
    const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
    const [rows] = await votelyDb.query(
      `SELECT id, uid, status, txid FROM goldminer_play_transactions WHERE payment_id = ? LIMIT 1`, [paymentId]
    );
    if (!rows.length) return res.status(404).json({ success: false, error: "Extra play payment record not found" });
    const purchase = rows[0];
    if (String(purchase.uid) !== String(piUser.uid)) return res.status(409).json({ success: false, error: "Payment does not belong to this account" });
    if (purchase.status === "completed") return res.json({ success: true, granted: true, alreadyProcessed: true });
    if (purchase.status !== "approved") return res.status(409).json({ success: false, error: "Payment has not been approved yet" });
    const payment = await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
    const metadata = payment?.metadata && typeof payment.metadata === "object" ? payment.metadata : {};
    const valid = payment?.identifier === paymentId && String(payment.user_uid) === String(piUser.uid) &&
      Number(payment.amount) === GOLDMINER_EXTRA_PLAY_PRICE_PI && payment.direction === "user_to_app" &&
      metadata.app === "goldminer" && metadata.purpose === "extra_play_purchase" && String(metadata.buyerUid) === String(piUser.uid) &&
      !payment.status?.cancelled && !payment.status?.user_cancelled;
    if (!valid || (payment.transaction?.txid && payment.transaction.txid !== txid)) {
      return res.status(400).json({ success: false, error: "Pi payment verification failed" });
    }
    let completion;
    try {
      completion = await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}/complete`, { method: "POST", body: JSON.stringify({ txid }) });
    } catch (completionError) {
      const refreshed = await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
      if (!(refreshed.status?.developer_completed && refreshed.transaction?.verified && refreshed.transaction?.txid === txid)) throw completionError;
      completion = refreshed;
    }
    if (!(completion?.status?.developer_completed && completion?.transaction?.verified && completion?.transaction?.txid === txid)) {
      const refreshed = await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
      if (!(refreshed.status?.developer_completed && refreshed.transaction?.verified && refreshed.transaction?.txid === txid)) {
        throw Object.assign(new Error("Pi has not confirmed payment completion yet"), { statusCode: 409 });
      }
    }
    conn = await votelyDb.getConnection();
    await conn.beginTransaction();
    const [locked] = await conn.query(`SELECT id, uid, status, txid FROM goldminer_play_transactions WHERE payment_id = ? FOR UPDATE`, [paymentId]);
    if (!locked.length || String(locked[0].uid) !== String(piUser.uid)) { await conn.rollback(); return res.status(409).json({ success: false, error: "Payment record changed during completion" }); }
    if (locked[0].status === "completed") { await conn.commit(); return res.json({ success: true, granted: true, alreadyProcessed: true }); }
    if (locked[0].status !== "approved" || (locked[0].txid && locked[0].txid !== txid)) { await conn.rollback(); return res.status(409).json({ success: false, error: "Payment state or transaction hash mismatch" }); }
    await conn.query(`INSERT INTO goldminer_play_credits (uid, source, reference_id, status) VALUES (?, 'pi', ?, 'available')`, [piUser.uid, paymentId]);
    await conn.query(`UPDATE goldminer_play_transactions SET status = 'completed', txid = ?, completed_at = UTC_TIMESTAMP() WHERE id = ?`, [txid, locked[0].id]);
    await conn.commit();
    const status = await getGoldMinerPlayStatus(piUser.uid, goldMinerPlayDayKey());
    return res.json({ success: true, granted: true, ...status });
  } catch (error) {
    if (conn) { try { await conn.rollback(); } catch (_) {} }
    if (error?.code === "ER_DUP_ENTRY") return res.json({ success: true, granted: true, alreadyProcessed: true });
    return sendGoldMinerError(res, error, "Unable to complete extra play payment");
  } finally {
    if (conn) conn.release();
  }
});

// =====================================================
// GOLD MINER - LEADERBOARD & REWARD CLAIMS
// =====================================================
const GOLDMINER_PRIZES = Object.freeze({
  daily: [4, 2, 1],
  weekly: [20, 10, 5],
  monthly: [40, 20, 10]
});

function goldMinerPeriodBounds(period, periodKey) {
  if (!["daily", "weekly", "monthly"].includes(period) ||
      typeof periodKey !== "string" || !/^\d{4}-\d{2}(-\d{2})?$/.test(periodKey)) {
    const error = new Error("Invalid leaderboard period");
    error.statusCode = 400;
    throw error;
  }
  // Period keys represent calendar dates in UTC+7.
  const parts = periodKey.split("-").map(Number);
  const start = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] || 1) - 7 * 3600000);
  if (period === "daily") {
    if (parts.length !== 3) throw Object.assign(new Error("Daily period requires YYYY-MM-DD"), { statusCode: 400 });
    return { start, end: new Date(start.getTime() + 86400000) };
  }
  if (period === "weekly") {
    if (parts.length !== 3) throw Object.assign(new Error("Weekly period requires Monday YYYY-MM-DD"), { statusCode: 400 });
    const weekday = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
    if (weekday !== 1) throw Object.assign(new Error("Weekly period key must be a Monday"), { statusCode: 400 });
    return { start, end: new Date(start.getTime() + 7 * 86400000) };
  }
  if (parts.length !== 2) throw Object.assign(new Error("Monthly period requires YYYY-MM"), { statusCode: 400 });
  return { start, end: new Date(Date.UTC(parts[0], parts[1], 1) - 7 * 3600000) };
}

function goldMinerSqlUtc(date) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function goldMinerCurrentPeriodKey(period, now = new Date()) {
  const local = new Date(now.getTime() + 7 * 3600000);
  const y = local.getUTCFullYear();
  const m = String(local.getUTCMonth() + 1).padStart(2, "0");
  const d = String(local.getUTCDate()).padStart(2, "0");
  if (period === "monthly") return `${y}-${m}`;
  if (period === "daily") return `${y}-${m}-${d}`;
  const day = local.getUTCDay() || 7;
  local.setUTCDate(local.getUTCDate() - day + 1);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}-${String(local.getUTCDate()).padStart(2, "0")}`;
}

function goldMinerPreviousPeriodKey(period, now = new Date()) {
  const current = goldMinerCurrentPeriodKey(period, now);
  const bounds = goldMinerPeriodBounds(period, current);
  const previousStart = new Date(bounds.start.getTime() - 1000);
  return goldMinerCurrentPeriodKey(period, previousStart);
}

function goldMinerBearerToken(req) {
  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : req.body?.accessToken;
}

// Gold Miner rewarded ads use Vietnam calendar days (UTC+7).
// Timestamps are stored as UTC values in goldminer_ad_logs.created_at.
function goldMinerAdDayBounds(now = new Date()) {
  const vietnamNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const utcMidnight = Date.UTC(
    vietnamNow.getUTCFullYear(),
    vietnamNow.getUTCMonth(),
    vietnamNow.getUTCDate()
  ) - 7 * 60 * 60 * 1000;
  return {
    start: new Date(utcMidnight),
    end: new Date(utcMidnight + 24 * 60 * 60 * 1000)
  };
}

function goldMinerAdSqlUtc(date) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

const GOLDMINER_DAILY_AD_LIMIT = 6;
const GOLDMINER_AD_BOOST_TYPES = Object.freeze(["time_15s", "gold_x2", "bomb_1"]);

async function getGoldMinerAdStatus(uid, bounds, executor = votelyDb) {
  const [rows] = await executor.query(
    `SELECT boost_type, COUNT(*) AS watched
     FROM goldminer_ad_logs
     WHERE uid = ? AND provider = 'pi_network' AND status = 'approved'
       AND created_at >= ? AND created_at < ?
     GROUP BY boost_type`,
    [String(uid), goldMinerAdSqlUtc(bounds.start), goldMinerAdSqlUtc(bounds.end)]
  );
  const boosters = { time_15s: 0, gold_x2: 0, bomb_1: 0 };
  for (const row of rows) {
    if (Object.prototype.hasOwnProperty.call(boosters, row.boost_type)) {
      boosters[row.boost_type] = Number(row.watched) || 0;
    }
  }
  const [playAdRows] = await executor.query(
    `SELECT COUNT(*) AS watched FROM goldminer_play_ad_rewards
     WHERE uid = ? AND created_at >= ? AND created_at < ?`,
    [String(uid), goldMinerAdSqlUtc(bounds.start), goldMinerAdSqlUtc(bounds.end)]
  );
  // Booster ads and extra-play ads share one six-per-day quota.
  const watched = rows.reduce((sum, row) => sum + (Number(row.watched) || 0), 0) + Number(playAdRows?.[0]?.watched || 0);
  return {
    watched,
    dailyLimit: GOLDMINER_DAILY_AD_LIMIT,
    remaining: Math.max(0, GOLDMINER_DAILY_AD_LIMIT - watched),
    boosters
  };
}

// Current daily quota and per-Booster breakdown.
app.post(
  "/register-backend/api/goldminer/ads/status",
  limitVotelyRequests(60, 60 * 1000, (req) => `goldminer-ad-status:${req.ip || req.socket.remoteAddress}`),
  async (req, res) => {
    try {
      const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
      const bounds = goldMinerAdDayBounds();
      const status = await getGoldMinerAdStatus(piUser.uid, bounds);
      return res.json({ success: true, ...status, resetTimezone: "Asia/Ho_Chi_Minh" });
    } catch (error) {
      return sendGoldMinerError(res, error, "Unable to load rewarded ad status");
    }
  }
);

// Record a client-reported Pi SDK AD_REWARDED result. This is intentionally
// client-trusted until Pi Ads provides server-verifiable reward identifiers.
app.post(
  "/register-backend/api/goldminer/ads/log",
  limitVotelyRequests(30, 60 * 1000, (req) => `goldminer-ad-log:${req.ip || req.socket.remoteAddress}`),
  async (req, res) => {
    const { boost_type: boostType, status, ad_id: adId, request_id: requestId } = req.body || {};
    if (!GOLDMINER_AD_BOOST_TYPES.includes(boostType)) {
      return res.status(400).json({ success: false, error: "Invalid Booster type" });
    }
    if (status !== "completed") {
      return res.status(400).json({ success: false, error: "Only completed rewarded ads can be recorded" });
    }
    if (typeof requestId !== "string" || !/^[a-f0-9-]{36}$/i.test(requestId)) {
      return res.status(400).json({ success: false, error: "Invalid ad request ID" });
    }
    if (adId != null && (typeof adId !== "string" || adId.length > 191)) {
      return res.status(400).json({ success: false, error: "Invalid ad ID" });
    }

    let conn;
    let lockName;
    let lockAcquired = false;
    try {
      const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
      const uid = String(piUser.uid);
      const username = String(piUser.username || "Miner").slice(0, 64);
      conn = await votelyDb.getConnection();
      lockName = `gm_ad_${createHash("sha256").update(uid).digest("hex").slice(0, 48)}`;
      const [lockRows] = await conn.query("SELECT GET_LOCK(?, 5) AS acquired", [lockName]);
      lockAcquired = Number(lockRows?.[0]?.acquired) === 1;
      if (!lockAcquired) {
        return res.status(503).json({ success: false, error: "Unable to reserve ad quota. Please retry." });
      }

      // Idempotency: a retried request must not consume a second daily view.
      const [existing] = await conn.query(
        `SELECT id FROM goldminer_ad_logs WHERE request_id = ? LIMIT 1`,
        [requestId]
      );
      if (existing.length) {
        const current = await getGoldMinerAdStatus(uid, goldMinerAdDayBounds(), conn);
        return res.json({ success: true, duplicate: true, ...current, resetTimezone: "Asia/Ho_Chi_Minh" });
      }

      const bounds = goldMinerAdDayBounds();
      const [countRows] = await conn.query(
        `SELECT
           (SELECT COUNT(*) FROM goldminer_ad_logs WHERE uid = ? AND provider = 'pi_network' AND status = 'approved' AND created_at >= ? AND created_at < ?) +
           (SELECT COUNT(*) FROM goldminer_play_ad_rewards WHERE uid = ? AND created_at >= ? AND created_at < ?) AS watched`,
        [uid, goldMinerAdSqlUtc(bounds.start), goldMinerAdSqlUtc(bounds.end), uid, goldMinerAdSqlUtc(bounds.start), goldMinerAdSqlUtc(bounds.end)]
      );
      const watched = Number(countRows?.[0]?.watched || 0);
      if (watched >= GOLDMINER_DAILY_AD_LIMIT) {
        const current = await getGoldMinerAdStatus(uid, bounds, conn);
        return res.status(429).json({ success: false, error: "Daily rewarded ad limit reached", ...current });
      }

      await conn.query(
        `INSERT INTO goldminer_ad_logs
         (uid, username, boost_type, provider, status, ad_id, request_id, created_at)
         VALUES (?, ?, ?, 'pi_network', 'approved', ?, ?, UTC_TIMESTAMP())`,
        [uid, username, boostType, adId || null, requestId]
      );
      const current = await getGoldMinerAdStatus(uid, goldMinerAdDayBounds(), conn);
      return res.json({ success: true, duplicate: false, ...current, resetTimezone: "Asia/Ho_Chi_Minh" });
    } catch (error) {
      if (error && error.code === "ER_DUP_ENTRY") {
        try {
          const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
          const current = await getGoldMinerAdStatus(String(piUser.uid), goldMinerAdDayBounds(), conn || votelyDb);
          return res.json({ success: true, duplicate: true, ...current, resetTimezone: "Asia/Ho_Chi_Minh" });
        } catch (nestedError) {
          return sendGoldMinerError(res, nestedError, "Unable to record rewarded ad");
        }
      }
      return sendGoldMinerError(res, error, "Unable to record rewarded ad");
    } finally {
      if (conn && lockAcquired) {
        try { await conn.query("SELECT RELEASE_LOCK(?)", [lockName]); } catch (releaseError) {
          console.error("[Gold Miner] Unable to release ad quota lock", releaseError);
        }
      }
      if (conn) conn.release();
    }
  }
);

app.post("/register-backend/api/goldminer/scores",
  limitVotelyRequests(20, 60 * 1000, (req) => `goldminer-score:${req.ip || req.socket.remoteAddress}`),
  async (req, res) => {
    try {
      const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
      const { runId, score, level, durationSeconds } = req.body || {};
      const cleanScore = Number(score);
      const cleanLevel = Number(level);
      const duration = Number(durationSeconds);
      if (typeof runId !== "string" || !/^[a-zA-Z0-9_-]{12,80}$/.test(runId) ||
          !Number.isSafeInteger(cleanScore) || cleanScore < 0 || cleanScore > 100000000 ||
          !Number.isInteger(cleanLevel) || cleanLevel < 0 || cleanLevel > 1000 ||
          (durationSeconds !== undefined && (!Number.isInteger(duration) || duration < 1 || duration > 86400))) {
        return res.status(400).json({ success: false, error: "Invalid game score payload" });
      }
      await votelyDb.query(
        `INSERT INTO goldminer_scores (run_id, pi_uid, username, score, level, duration_seconds, created_at)
         VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
        [runId, String(piUser.uid), String(piUser.username || "Miner").slice(0, 64), cleanScore, cleanLevel,
          durationSeconds === undefined ? null : duration]
      );
      return res.json({ success: true, recorded: true });
    } catch (error) {
      if (error && error.code === "ER_DUP_ENTRY") {
        return res.status(409).json({ success: false, error: "This game run has already been submitted" });
      }
      return sendGoldMinerError(res, error, "Unable to record game score");
    }
  }
);

app.get("/register-backend/api/goldminer/leaderboard",
  limitVotelyRequests(120, 60 * 1000, (req) => `goldminer-board:${req.ip || req.socket.remoteAddress}`),
  async (req, res) => {
    try {
      const period = String(req.query.period || "daily");
      if (!["daily", "weekly", "monthly"].includes(period)) {
        return res.status(400).json({ success: false, error: "Invalid leaderboard period" });
      }
      const periodKey = goldMinerCurrentPeriodKey(period);
      const { start, end } = goldMinerPeriodBounds(period, periodKey);
      const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
      const [rows] = await votelyDb.query(
        `SELECT pi_uid, MAX(username) AS username, COALESCE(SUM(score), 0) AS score,
                MAX(level) AS level, COUNT(*) AS runs,
                MAX(CASE WHEN score > 0 THEN created_at END) AS total_reached_at
         FROM goldminer_scores
         WHERE created_at >= ? AND created_at < ?
         GROUP BY pi_uid
         ORDER BY score DESC, total_reached_at ASC, pi_uid ASC
         LIMIT ${limit}`,
        [goldMinerSqlUtc(start), goldMinerSqlUtc(end)]
      );
      return res.json({
        success: true, period, periodKey,
        startsAt: start.toISOString(), endsAt: end.toISOString(),
        prizes: GOLDMINER_PRIZES[period],
        leaderboard: rows.map((row, index) => ({
          rank: index + 1, username: row.username || "Miner",
          score: Number(row.score), level: Number(row.level), runs: Number(row.runs)
        }))
      });
    } catch (error) {
      return sendGoldMinerError(res, error, "Unable to load leaderboard");
    }
  }
);


// Public, completed-period winners. This endpoint intentionally does not require Pi sign-in.
app.get("/register-backend/api/goldminer/rewards/public-winners",
  limitVotelyRequests(120, 60 * 1000, (req) => `goldminer-winners:${req.ip || req.socket.remoteAddress}`),
  async (req, res) => {
    try {
      const periods = {};
      for (const period of ["daily", "weekly", "monthly"]) {
        const periodKey = goldMinerPreviousPeriodKey(period);
        const bounds = goldMinerPeriodBounds(period, periodKey);
        const [rows] = await votelyDb.query(
          `SELECT pi_uid, MAX(username) AS username, COALESCE(SUM(score), 0) AS score,
                  MAX(CASE WHEN score > 0 THEN created_at END) AS total_reached_at
           FROM goldminer_scores
           WHERE created_at >= ? AND created_at < ?
           GROUP BY pi_uid
           ORDER BY score DESC, total_reached_at ASC, pi_uid ASC
           LIMIT 3`,
          [goldMinerSqlUtc(bounds.start), goldMinerSqlUtc(bounds.end)]
        );
        // Only expose a blockchain hash for a claim that the backend has marked paid.
        // Match the claim to the same period, user and final prize rank.
        const [paidClaims] = await votelyDb.query(
          `SELECT uid, prize_rank, payout_txid
           FROM goldminer_reward_claims
           WHERE period_type = ? AND period_key = ?
             AND status = 'paid' AND payout_state = 'success'
             AND payout_txid IS NOT NULL AND payout_txid <> ''`,
          [period, periodKey]
        );
        const paidClaimByUid = new Map(
          paidClaims.map((claim) => [String(claim.uid), claim])
        );
        periods[period] = {
          periodKey,
          winners: rows.map((row, index) => {
            const rank = index + 1;
            const claim = paidClaimByUid.get(String(row.pi_uid));
            const txid = claim && Number(claim.prize_rank) === rank
              ? String(claim.payout_txid).trim()
              : null;
            return {
              rank,
              username: row.username || "Miner",
              score: Number(row.score),
              amountPi: GOLDMINER_PRIZES[period][index],
              txid: txid || null
            };
          })
        };
      }
      return res.json({ success: true, periods });
    } catch (error) {
      return sendGoldMinerError(res, error, "Unable to load previous winners");
    }
  }
);

// Current position in the selected live period; not the final prize-winning rank.
app.get("/register-backend/api/goldminer/my-rank",
  limitVotelyRequests(60, 60 * 1000, (req) => `goldminer-my-rank:${req.ip || req.socket.remoteAddress}`),
  async (req, res) => {
    try {
      const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
      const period = String(req.query.period || "daily");
      if (!["daily", "weekly", "monthly"].includes(period)) {
        return res.status(400).json({ success: false, error: "Invalid leaderboard period" });
      }
      const periodKey = goldMinerCurrentPeriodKey(period);
      const bounds = goldMinerPeriodBounds(period, periodKey);
      const [ranked] = await votelyDb.query(
        `SELECT pi_uid, COALESCE(SUM(score), 0) AS score,
                MAX(CASE WHEN score > 0 THEN created_at END) AS total_reached_at
         FROM goldminer_scores
         WHERE created_at >= ? AND created_at < ?
         GROUP BY pi_uid
         ORDER BY score DESC, total_reached_at ASC, pi_uid ASC`,
        [goldMinerSqlUtc(bounds.start), goldMinerSqlUtc(bounds.end)]
      );
      const index = ranked.findIndex((row) => String(row.pi_uid) === String(piUser.uid));
      return res.json({
        success: true,
        period,
        periodKey,
        rank: index < 0 ? null : index + 1,
        totalPlayers: ranked.length
      });
    } catch (error) {
      return sendGoldMinerError(res, error, "Unable to load your current rank");
    }
  }
);

app.get("/register-backend/api/goldminer/me",
  limitVotelyRequests(60, 60 * 1000, (req) => `goldminer-me:${req.ip || req.socket.remoteAddress}`),
  async (req, res) => {
    try {
      const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
      const [rows] = await votelyDb.query(
        `SELECT COUNT(*) AS games, COALESCE(MAX(score), 0) AS bestScore,
                COALESCE(MAX(level), 0) AS bestLevel, COALESCE(SUM(score), 0) AS lifetime
         FROM goldminer_scores WHERE pi_uid = ?`, [String(piUser.uid)]
      );
      const [claims] = await votelyDb.query(
        `SELECT period_type, period_key, prize_rank, amount_pi, wallet_address, status, payout_state, payout_txid, created_at
         FROM goldminer_reward_claims WHERE uid = ? ORDER BY created_at DESC LIMIT 10`, [String(piUser.uid)]
      );
      return res.json({ success: true, user: { username: piUser.username || "Miner" },
        stats: rows[0], claims });
    } catch (error) {
      return sendGoldMinerError(res, error, "Unable to load player stats");
    }
  }
);

app.get("/register-backend/api/goldminer/rewards/eligibility",
  limitVotelyRequests(60, 60 * 1000, (req) => `goldminer-eligibility:${req.ip || req.socket.remoteAddress}`),
  async (req, res) => {
    try {
      const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
      const period = String(req.query.period || "daily");
      if (!["daily", "weekly", "monthly"].includes(period)) {
        return res.status(400).json({ success: false, error: "Invalid reward period" });
      }
      const periodKey = goldMinerPreviousPeriodKey(period);
      const bounds = goldMinerPeriodBounds(period, periodKey);
      const [ranked] = await votelyDb.query(
        `SELECT pi_uid, COALESCE(SUM(score), 0) AS score,
                MAX(CASE WHEN score > 0 THEN created_at END) AS total_reached_at
         FROM goldminer_scores
         WHERE created_at >= ? AND created_at < ?
         GROUP BY pi_uid
         ORDER BY score DESC, total_reached_at ASC, pi_uid ASC
         LIMIT 3`,
        [goldMinerSqlUtc(bounds.start), goldMinerSqlUtc(bounds.end)]
      );
      const rank = ranked.findIndex((row) => String(row.pi_uid) === String(piUser.uid)) + 1;
      if (rank < 1 || rank > 3) {
        return res.json({ success: true, eligible: false, period, periodKey });
      }
      const [existing] = await votelyDb.query(
        `SELECT status FROM goldminer_reward_claims
         WHERE period_type = ? AND period_key = ? AND uid = ? LIMIT 1`,
        [period, periodKey, String(piUser.uid)]
      );
      return res.json({
        success: true,
        eligible: existing.length === 0,
        alreadyClaimed: existing.length > 0,
        status: existing[0]?.status || null,
        period,
        periodKey,
        rank,
        amountPi: GOLDMINER_PRIZES[period][rank - 1]
      });
    } catch (error) {
      return sendGoldMinerError(res, error, "Unable to check reward eligibility");
    }
  }
);

app.post("/register-backend/api/goldminer/rewards/claim",
  limitVotelyRequests(10, 60 * 60 * 1000, (req) => `goldminer-claim:${req.ip || req.socket.remoteAddress}`),
  async (req, res) => {
    try {
      const piUser = await verifyGoldMinerAccessToken(goldMinerBearerToken(req));
      const { period, walletAddress } = req.body || {};
      if (!["daily", "weekly", "monthly"].includes(period) ||
          typeof walletAddress !== "string" || !/^G[A-Z2-7]{55}$/.test(walletAddress.trim())) {
        return res.status(400).json({ success: false, error: "Invalid reward claim details or Pi wallet address" });
      }
      const periodKey = goldMinerPreviousPeriodKey(period);
      const bounds = goldMinerPeriodBounds(period, periodKey);
      if (bounds.end.getTime() > Date.now()) {
        return res.status(409).json({ success: false, error: "This reward period has not ended yet" });
      }
      const [ranked] = await votelyDb.query(
        `SELECT pi_uid, MAX(username) AS username, COALESCE(SUM(score), 0) AS score,
                MAX(CASE WHEN score > 0 THEN created_at END) AS total_reached_at
         FROM goldminer_scores WHERE created_at >= ? AND created_at < ?
         GROUP BY pi_uid ORDER BY score DESC, total_reached_at ASC, pi_uid ASC LIMIT 3`,
        [goldMinerSqlUtc(bounds.start), goldMinerSqlUtc(bounds.end)]
      );
      const rank = ranked.findIndex((row) => String(row.pi_uid) === String(piUser.uid)) + 1;
      if (rank < 1 || rank > 3) {
        return res.status(403).json({ success: false, error: "Your account did not reach a prize-winning rank for this period" });
      }
      const amount = GOLDMINER_PRIZES[period][rank - 1];
      if (!GOLDMINER_SEND_API_URL || !GOLDMINER_SEND_ADMIN_TOKEN) {
        return res.status(503).json({ success: false, error: "Gold Miner payout service is not configured" });
      }

      const [insertResult] = await votelyDb.query(
        `INSERT INTO goldminer_reward_claims
         (uid, username, period_type, period_key, prize_rank, amount_pi, wallet_address, status, payout_state)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 'processing')`,
        [String(piUser.uid), String(piUser.username || "Miner").slice(0, 64), period, periodKey, rank, amount, walletAddress.trim()]
      );
      const claimId = Number(insertResult.insertId);
      const withdrawId = GOLDMINER_SEND_ID_BASE + claimId;
      if (!Number.isSafeInteger(withdrawId) || withdrawId <= GOLDMINER_SEND_ID_BASE) {
        await votelyDb.query(
          `UPDATE goldminer_reward_claims SET payout_state = 'failed' WHERE id = ?`, [claimId]
        );
        throw new Error("Unable to create a valid Pay Of Pi withdraw ID");
      }

      await votelyDb.query(
        `UPDATE goldminer_reward_claims SET send_withdraw_id = ? WHERE id = ?`,
        [String(withdrawId), claimId]
      );

      let sendResponse;
      try {
        const response = await fetch(GOLDMINER_SEND_API_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            admin_token: GOLDMINER_SEND_ADMIN_TOKEN,
            withdraw_id: String(withdrawId),
            to: walletAddress.trim(),
            amount: String(amount)
          }),
          signal: AbortSignal.timeout(60000)
        });
        sendResponse = await response.json().catch(() => ({}));
        if (!response.ok || sendResponse.success !== true) {
          await votelyDb.query(
            `UPDATE goldminer_reward_claims SET payout_state = 'failed' WHERE id = ?`, [claimId]
          );
          return res.status(502).json({
            success: false, status: "pending", payoutStatus: "failed",
            error: "Pay Of Pi could not complete this reward transfer"
          });
        }
      } catch (sendError) {
        // A timeout/network error is ambiguous: Pay Of Pi may already have sent the Pi.
        // Keep the same withdraw_id and mark it unknown; never create a replacement ID.
        await votelyDb.query(
          `UPDATE goldminer_reward_claims SET payout_state = 'unknown' WHERE id = ?`, [claimId]
        );
        console.error("[Gold Miner] Payout result is unknown", sendError);
        return res.status(202).json({
          success: true, status: "pending", payoutStatus: "unknown", claimId,
          withdrawId: String(withdrawId), period, periodKey, rank, amountPi: amount,
          walletAddress: walletAddress.trim(),
          message: "Reward claim was recorded; payout result requires reconciliation"
        });
      }

      // Pay Of Pi /api/send returns the on-chain transaction hash in `hash`.
      const txid = typeof sendResponse.hash === "string" ? sendResponse.hash :
        (typeof sendResponse.txid === "string" ? sendResponse.txid :
          (typeof sendResponse.tx_hash === "string" ? sendResponse.tx_hash : null));
      await votelyDb.query(
        `UPDATE goldminer_reward_claims
         SET status = 'paid', payout_state = 'success', payout_txid = ? WHERE id = ?`,
        [txid, claimId]
      );
      return res.json({
        success: true,
        status: "paid",
        payoutStatus: "success",
        claimId,
        withdrawId: String(withdrawId),
        period,
        periodKey,
        rank,
        amountPi: amount,
        walletAddress: walletAddress.trim(),
        txid
      });
    } catch (error) {
      if (error && error.code === "ER_DUP_ENTRY") {
        return res.status(409).json({ success: false, error: "A reward claim already exists for this prize or account" });
      }
      return sendGoldMinerError(res, error, "Unable to submit reward claim");
    }
  }
);

app.post("/register-backend/api/goldminer/boosters/inventory", limitVotelyRequests(60, 60 * 1000, (req) => `goldminer-inventory:${req.ip || req.socket.remoteAddress}`), async (req, res) => {
  try {
    const piUser = await verifyGoldMinerAccessToken(req.body?.accessToken);
    const [rows] = await votelyDb.query(
      `SELECT booster_type, quantity FROM goldminer_booster_inventory WHERE uid = ?`,
      [piUser.uid]
    );
    const inventory = { time_15s: 0, gold_x2: 0, bomb_1: 0 };
    for (const row of rows) if (Object.prototype.hasOwnProperty.call(inventory, row.booster_type)) {
      inventory[row.booster_type] = Number(row.quantity) || 0;
    }
    return res.json({ success: true, inventory });
  } catch (error) {
    return sendGoldMinerError(res, error, "Unable to load Booster inventory");
  }
});

app.post("/register-backend/api/goldminer/boosters/consume", limitVotelyRequests(30, 60 * 1000, (req) => `goldminer-consume:${req.ip || req.socket.remoteAddress}`), async (req, res) => {
  const { accessToken, boosterType } = req.body || {};
  if (!Object.prototype.hasOwnProperty.call(GOLDMINER_BOOSTERS, boosterType)) {
    return res.status(400).json({ success: false, error: "Invalid Booster type" });
  }
  let conn;
  try {
    const piUser = await verifyGoldMinerAccessToken(accessToken);
    conn = await votelyDb.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query(
      `SELECT quantity FROM goldminer_booster_inventory WHERE uid = ? AND booster_type = ? FOR UPDATE`,
      [piUser.uid, boosterType]
    );
    if (!rows.length || Number(rows[0].quantity) < 1) {
      await conn.rollback();
      return res.status(409).json({ success: false, error: "No Booster available" });
    }
    await conn.query(
      `UPDATE goldminer_booster_inventory SET quantity = quantity - 1, updated_at = UTC_TIMESTAMP()
       WHERE uid = ? AND booster_type = ? AND quantity > 0`, [piUser.uid, boosterType]
    );
    const [remaining] = await conn.query(
      `SELECT quantity FROM goldminer_booster_inventory WHERE uid = ? AND booster_type = ? LIMIT 1`,
      [piUser.uid, boosterType]
    );
    await conn.commit();
    return res.json({ success: true, boosterType, quantity: Number(remaining[0]?.quantity || 0) });
  } catch (error) {
    if (conn) { try { await conn.rollback(); } catch (_) {} }
    return sendGoldMinerError(res, error, "Unable to consume Booster");
  } finally {
    if (conn) conn.release();
  }
});

app.post("/register-backend/api/goldminer/boosters/approve", limitVotelyRequests(30, 60 * 1000, (req) => `goldminer-approve:${req.ip || req.socket.remoteAddress}`), async (req, res) => {
  const { accessToken, paymentId, boosterType } = req.body || {};
  if (typeof paymentId !== "string" || !paymentId.trim() || paymentId.length > 191 ||
      !Object.prototype.hasOwnProperty.call(GOLDMINER_BOOSTERS, boosterType)) {
    return res.status(400).json({ success: false, error: "Invalid Booster payment request" });
  }
  try {
    const piUser = await verifyGoldMinerAccessToken(accessToken);
    const payment = await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
    if (!validateGoldMinerPayment(payment, paymentId, piUser.uid, boosterType)) {
      return res.status(400).json({ success: false, error: "Pi payment does not match this Booster" });
    }
    const [existing] = await votelyDb.query(
      `SELECT uid, booster_type, amount_pi, status FROM goldminer_booster_transactions WHERE payment_id = ? LIMIT 1`,
      [paymentId]
    );
    if (existing.length && (String(existing[0].uid) !== String(piUser.uid) ||
        existing[0].booster_type !== boosterType || Number(existing[0].amount_pi) !== 0.1)) {
      return res.status(409).json({ success: false, error: "Payment ID is already linked to another Booster" });
    }
    if (!existing.length) {
      await votelyDb.query(
        `INSERT INTO goldminer_booster_transactions (uid, username, payment_id, booster_type, amount_pi, status, pi_metadata)
         VALUES (?, ?, ?, ?, 0.1, 'pending', ?)`,
        [piUser.uid, piUser.username || "Miner", paymentId, boosterType, JSON.stringify(payment.metadata || {})]
      );
    }
    if (payment.status?.developer_completed) {
      return res.status(409).json({ success: false, error: "Payment is already completed; retry completion verification" });
    }
    if (!payment.status?.developer_approved) {
      await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}/approve`, {
        method: "POST", body: JSON.stringify({})
      });
    }
    await votelyDb.query(
      `UPDATE goldminer_booster_transactions SET status = 'approved', approved_at = COALESCE(approved_at, UTC_TIMESTAMP())
       WHERE payment_id = ? AND status IN ('pending', 'approved')`, [paymentId]
    );
    return res.json({ success: true, approved: true });
  } catch (error) {
    return sendGoldMinerError(res, error, "Unable to approve Booster payment");
  }
});

app.post("/register-backend/api/goldminer/boosters/complete", limitVotelyRequests(30, 60 * 1000, (req) => `goldminer-complete:${req.ip || req.socket.remoteAddress}`), async (req, res) => {
  const { accessToken, paymentId, txid, boosterType } = req.body || {};
  if (typeof paymentId !== "string" || !paymentId.trim() || paymentId.length > 191 ||
      typeof txid !== "string" || !txid.trim() || txid.length > 191 ||
      !Object.prototype.hasOwnProperty.call(GOLDMINER_BOOSTERS, boosterType)) {
    return res.status(400).json({ success: false, error: "Invalid Booster completion request" });
  }
  let conn;
  try {
    const piUser = await verifyGoldMinerAccessToken(accessToken);
    const [rows] = await votelyDb.query(
      `SELECT id, uid, booster_type, amount_pi, status, txid FROM goldminer_booster_transactions WHERE payment_id = ? LIMIT 1`,
      [paymentId]
    );
    if (!rows.length) return res.status(404).json({ success: false, error: "Booster payment record not found" });
    const purchase = rows[0];
    if (String(purchase.uid) !== String(piUser.uid) || purchase.booster_type !== boosterType || Number(purchase.amount_pi) !== 0.1) {
      return res.status(409).json({ success: false, error: "Booster payment does not match the stored record" });
    }
    if (purchase.status === "completed") {
      return res.json({ success: true, granted: true, alreadyProcessed: true, boosterType });
    }
    if (purchase.status !== "approved") {
      return res.status(409).json({ success: false, error: "Booster payment has not been approved yet" });
    }
    const payment = await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
    if (!validateGoldMinerPayment(payment, paymentId, piUser.uid, boosterType) ||
        (payment.transaction?.txid && payment.transaction.txid !== txid)) {
      return res.status(400).json({ success: false, error: "Pi payment verification failed" });
    }
    let completion;
    try {
      completion = await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}/complete`, {
        method: "POST", body: JSON.stringify({ txid })
      });
    } catch (completionError) {
      const refreshed = await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
      if (!(refreshed.status?.developer_completed && refreshed.transaction?.verified && refreshed.transaction?.txid === txid)) {
        throw completionError;
      }
      completion = refreshed;
    }
    if (!(completion?.status?.developer_completed && completion?.transaction?.verified && completion?.transaction?.txid === txid)) {
      const refreshed = await goldMinerPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
      if (!(refreshed.status?.developer_completed && refreshed.transaction?.verified && refreshed.transaction?.txid === txid)) {
        const error = new Error("Pi has not confirmed payment completion yet"); error.statusCode = 409; throw error;
      }
    }
    conn = await votelyDb.getConnection();
    await conn.beginTransaction();
    const [locked] = await conn.query(
      `SELECT id, uid, booster_type, status, txid FROM goldminer_booster_transactions WHERE payment_id = ? FOR UPDATE`, [paymentId]
    );
    if (!locked.length || String(locked[0].uid) !== String(piUser.uid) || locked[0].booster_type !== boosterType) {
      await conn.rollback(); return res.status(409).json({ success: false, error: "Booster transaction changed during completion" });
    }
    if (locked[0].status === "completed") {
      await conn.commit(); return res.json({ success: true, granted: true, alreadyProcessed: true, boosterType });
    }
    if (locked[0].txid && locked[0].txid !== txid) {
      await conn.rollback(); return res.status(409).json({ success: false, error: "Transaction ID mismatch" });
    }
    await conn.query(
      `INSERT INTO goldminer_booster_inventory (uid, booster_type, quantity) VALUES (?, ?, 1)
       ON DUPLICATE KEY UPDATE quantity = quantity + 1, updated_at = UTC_TIMESTAMP()`, [piUser.uid, boosterType]
    );
    await conn.query(
      `UPDATE goldminer_booster_transactions SET status = 'completed', txid = ?, completed_at = UTC_TIMESTAMP() WHERE id = ?`,
      [txid, locked[0].id]
    );
    await conn.commit();
    return res.json({ success: true, granted: true, boosterType });
  } catch (error) {
    if (conn) { try { await conn.rollback(); } catch (_) {} }
    return sendGoldMinerError(res, error, "Unable to complete Booster payment");
  } finally {
    if (conn) conn.release();
  }
});


// =====================================================
// VOTELY - SYNC PI USER
// =====================================================

app.post(
  "/register-backend/api/votely/sync-user",
  verifyVotelyServiceRequest,
  limitVotelyRequests(10, 15 * 60 * 1000, (req) => {
    const token = typeof req.body.accessToken === "string" ? req.body.accessToken : "";
    return `sync:${createHash("sha256").update(token).digest("hex")}`;
  }),
  async (req, res) => {

    const { accessToken } = req.body;

    if (
        !accessToken ||
        typeof accessToken !== "string" ||
        accessToken.length > 4096
    ) {
        return res.status(400).json({
            success: false,
            error: "Missing accessToken"
        });
    }

    let conn;

    try {

        // 1. Xác minh accessToken trực tiếp với Pi
        const piResponse = await fetch(
            "https://api.minepi.com/v2/me",
            {
                headers: {
                    Authorization: `Bearer ${accessToken}`
                },
                signal: AbortSignal.timeout(10000)
            }
        );

        if (!piResponse.ok) {
            return res.status(401).json({
                success: false,
                error: "Invalid Pi accessToken"
            });
        }

        const data = await piResponse.json();
        const piUser = data.user ?? data;

        if (!piUser.uid || !piUser.username) {
            return res.status(401).json({
                success: false,
                error: "Invalid Pi user data"
            });
        }

        const uid = String(piUser.uid);
        const username = String(piUser.username);

        // 2. Bắt đầu transaction MySQL
        conn = await votelyDb.getConnection();

        await conn.beginTransaction();

        // 3. Tạo tài khoản theo cách an toàn khi nhiều request đăng nhập đồng thời.
        // affectedRows = 1 chỉ khi UID thực sự được tạo mới; đăng nhập lại không nhận thưởng.
        const [insertUser] = await conn.query(
            `INSERT IGNORE INTO votely_users (uid, username)
             VALUES (?, ?)`,
            [uid, username]
        );
        const isNewUser = Number(insertUser.affectedRows) === 1;

        // Luôn cập nhật username mới nhất từ Pi.
        await conn.query(
            `UPDATE votely_users SET username = ? WHERE uid = ?`,
            [username, uid]
        );

        // 4. Lấy và khóa tài khoản Votely trong transaction.
        const [users] = await conn.query(
            `SELECT id, uid, username, status
             FROM votely_users
             WHERE uid = ?
             LIMIT 1
             FOR UPDATE`,
            [uid]
        );

        const user = users[0];
        if (!user) {
            throw new Error("Unable to create or load Votely account");
        }

        if (user.status !== "active") {
            await conn.rollback();
            return res.status(403).json({
                success: false,
                error: "Votely account suspended"
            });
        }

        // 5. Tạo ví nếu chưa có và khóa số dư để cộng thưởng nguyên tử.
        await conn.query(
            `INSERT IGNORE INTO votely_vt_accounts (user_id, balance)
             VALUES (?, 0)`,
            [user.id]
        );

        const [accountsBefore] = await conn.query(
            `SELECT balance
             FROM votely_vt_accounts
             WHERE user_id = ?
             LIMIT 1
             FOR UPDATE`,
            [user.id]
        );

        if (!accountsBefore.length) {
            throw new Error("Unable to create Votely VT account");
        }

        // 6. Welcome bonus: chỉ cộng đúng một lần, ngay khi UID được tạo lần đầu.
        // Khóa idempotency cố định theo UID là lớp bảo vệ bổ sung ở cấp database.
        let welcomeBonusGranted = false;
        if (isNewUser) {
            const [bonusRows] = await conn.query(
                `SELECT id
                 FROM votely_vt_ledger
                 WHERE idempotency_key = ?
                 LIMIT 1`,
                [`welcome_bonus:${uid}`]
            );

            if (!bonusRows.length) {
                const newBalance = (BigInt(accountsBefore[0].balance) + 5n).toString();
                await conn.query(
                    `UPDATE votely_vt_accounts
                     SET balance = ?
                     WHERE user_id = ?`,
                    [newBalance, user.id]
                );

                await conn.query(
                    `INSERT INTO votely_vt_ledger
                     (user_id, amount, balance_after, transaction_type,
                      reference_id, idempotency_key, description, metadata)
                     VALUES (?, 5, ?, 'welcome_bonus', ?, ?, ?, ?)`,
                    [
                        user.id,
                        newBalance,
                        String(user.uid),
                        `welcome_bonus:${uid}`,
                        'Welcome bonus for new Votely user',
                        JSON.stringify({ source: 'new_user_registration', bonus: 5 })
                    ]
                );
                welcomeBonusGranted = true;
            }
        }

        // 7. Trả số dư cuối cùng sau khi áp dụng welcome bonus.
        const [accounts] = await conn.query(
            `SELECT balance
             FROM votely_vt_accounts
             WHERE user_id = ?
             LIMIT 1`,
            [user.id]
        );

        await conn.commit();

        return res.json({
            success: true,
            message: "Votely account synchronized",
            user: {
                uid: user.uid,
                username: user.username
            },
            balance: accounts[0].balance,
            welcomeBonus: welcomeBonusGranted ? 5 : 0,
            isNewUser
        });

    } catch (error) {

        if (conn) {
            try {
                await conn.rollback();
            } catch (_) {}
        }

        console.error("Votely sync error:", error);

        return res.status(500).json({
            success: false,
            error: "Votely account synchronization failed"
        });

    } finally {

        if (conn) {
            conn.release();
        }
    }
  }
);

app.get(
  "/register-backend/api/votely/vt/balance",
  verifyVotelyServiceRequest,
  limitVotelyRequests(60, 60 * 1000, (req) => `balance:${req.votelyUserUid}`),
  async (req, res) => {
    if (!req.votelyUserUid) {
      return res.status(400).json({ success: false, error: "Missing user identity" });
    }

    try {
      const [accounts] = await votelyDb.query(
        `SELECT u.uid, u.username, a.balance
         FROM votely_users u
         INNER JOIN votely_vt_accounts a ON a.user_id = u.id
         WHERE u.uid = ? AND u.status = "active"
         LIMIT 1`,
        [req.votelyUserUid]
      );

      if (!accounts.length) {
        return res.status(404).json({ success: false, error: "Votely account not found" });
      }

      return res.json({
        success: true,
        user: {
          uid: accounts[0].uid,
          username: accounts[0].username
        },
        balance: accounts[0].balance
      });
    } catch (error) {
      console.error("Votely balance error:", error);
      return res.status(500).json({ success: false, error: "Unable to load VT balance" });
    }
  }
);

app.get(
  "/register-backend/api/votely/vt/history",
  verifyVotelyServiceRequest,
  limitVotelyRequests(60, 60 * 1000, (req) => `history:${req.votelyUserUid}`),
  async (req, res) => {
    if (!req.votelyUserUid) {
      return res.status(400).json({ success: false, error: "Missing user identity" });
    }

    const requestedLimit = Number(req.query.limit ?? 20);
    const limit = Number.isSafeInteger(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 50)
      : 20;
    const requestedCursor = Number(req.query.cursor ?? 0);
    const cursor = Number.isSafeInteger(requestedCursor) && requestedCursor > 0
      ? requestedCursor
      : null;

    try {
      const parameters = [req.votelyUserUid];
      let cursorFilter = "";

      if (cursor) {
        cursorFilter = " AND l.id < ?";
        parameters.push(cursor);
      }

      parameters.push(limit);

      const [entries] = await votelyDb.query(
        `SELECT l.id, l.amount, l.balance_after AS balanceAfter,
                l.transaction_type AS transactionType, l.reference_id AS referenceId,
                l.description, l.metadata, l.created_at AS createdAt
         FROM votely_vt_ledger l
         INNER JOIN votely_users u ON u.id = l.user_id
         WHERE u.uid = ? AND u.status = "active"${cursorFilter}
         ORDER BY l.id DESC
         LIMIT ?`,
        parameters
      );

      const nextCursor = entries.length === limit
        ? String(entries[entries.length - 1].id)
        : null;

      return res.json({ success: true, entries, nextCursor });
    } catch (error) {
      console.error("Votely history error:", error);
      return res.status(500).json({ success: false, error: "Unable to load VT history" });
    }
  }
);

//Mobile World
//mobileworld
// create muxed wallet
app.post(
  "/register-backend/mw/api/create-muxed",
  async (req, res) => {

    try {

      const {
        uid,
        username
      } = req.body;

      console.log(
        "📥 create-muxed uid:",
        uid
      );

      console.log(
        "👤 username:",
        username
      );

      if (!uid) {

        return res.status(400).json({
          success: false,
          error: "Missing uid"
        });
      }

      const BASE_ACCOUNT =
        "GAUI2USYXS2N4DIRDPJA7JZRSE52GOD6FBOO7ODMHZ3UARXL5QZO7AAO";

      // convert uid -> uint64
      function uidToUint64(uid) {

        // numeric uid
        if (/^\d+$/.test(uid)) {

          const n =
            BigInt(uid);

          const max =
            (BigInt(1)
              << BigInt(63))
            - BigInt(1);

          return (
            n & max
          ).toString();
        }

        // hash string uid
        let hash =
          BigInt(
            "1469598103934665603"
          );

        const prime =
          BigInt(
            "1099511628211"
          );

        for (
          let i = 0;
          i < uid.length;
          i++
        ) {

          hash =
            hash ^
            BigInt(
              uid.charCodeAt(i)
            );

          hash =
            (hash * prime) &
            (
              (BigInt(1)
                << BigInt(64))
              - BigInt(1)
            );
        }

        const max63 =
          (BigInt(1)
            << BigInt(63))
          - BigInt(1);

        return (
          hash & max63
        ).toString();
      }

      const uid64 =
        uidToUint64(uid);

      console.log(
        "🔢 uid64:",
        uid64
      );

      // create stellar account
      const baseAccount =
        new StellarSdk.Account(
          BASE_ACCOUNT,
          "0"
        );

      // create muxed
      const muxed =
        new StellarSdk.MuxedAccount(
          baseAccount,
          uid64
        );

      const address =
        muxed.accountId();

      console.log(
        "🏦 muxed wallet:",
        address
      );

      // save user if username exists
      if (username) {

        const checkSql = `
          SELECT id
          FROM mw_users
          WHERE muxed_wallet = ?
          LIMIT 1
        `;

        db.query(
          checkSql,
          [address],
          (checkErr, results) => {

            if (checkErr) {

              console.error(
                "❌ check wallet error:",
                checkErr
              );

              return res.json({
                success: true,
                muxed: address
              });
            }

            // wallet exists
            if (
              results &&
              results.length > 0
            ) {

              console.log(
                "⚠️ wallet already exists"
              );

              return res.json({
                success: true,
                muxed: address
              });
              }

            // save new user
            const insertSql = `
              INSERT INTO mw_users
              (
                username,
                uid,
                muxed_wallet,
                balance
              )
              VALUES (?, ?, ?, ?)
            `;

            db.query(
              insertSql,
              [
                username,
                uid,
                address,
                0
              ],
              (insertErr) => {

                if (insertErr) {

                  console.error(
                    "❌ insert error:",
                    insertErr
                  );

                } else {

                  console.log(
                    "✅ user saved"
                  );
                }

                return res.json({
                  success: true,
                  muxed: address
                });
              }
            );
          }
        );

      } else {

        return res.json({
          success: true,
          muxed: address
        });
      }

    } catch (err) {

      console.error(
        "❌ create-muxed error:",
        err
      );

      return res.status(500).json({
        success: false,
        error: err.message
      });
    }
  }
);

// get user wallet
app.get(
  "/register-backend/mw/api/get-wallet",
  (req, res) => {

    const { username } =
      req.query;

    if (!username) {

      return res.status(400).json({
        success: false,
        error:
          "Missing username"
      });
    }

    const sql = `
      SELECT muxed_wallet
      FROM mw_users
      WHERE username = ?
      LIMIT 1
    `;

    db.query(
      sql,
      [username],
      (err, results) => {

        if (err) {

          console.error(err);

          return res.status(500).json({
            success: false
          });
        }

        if (
          !results ||
          results.length === 0
        ) {

          return res.json({
            success: true,
            wallet: null
          });
        }

        return res.json({
          success: true,
          wallet:
            results[0]
              .muxed_wallet
        });
      }
    );
  }
);

// update user info
app.post(
  "/register-backend/mw/api/update-user",
  (req,res)=>{
    const{
      uid,
      username,
      full_name,
      phone,
      email,
      country,
      shipping_address
    }=req.body;
    console.log(
      "📥 update-user:",
      username,
      uid
    );
    if(
      !uid||
      !username
    ){
      return res.status(400).json({
        success:false,
        error:"Missing uid or username"
      });
    }
    const sql=`
      UPDATE mw_users
      SET
        full_name=?,
        phone=?,
        email=?,
        country=?,
        shipping_address=?
      WHERE uid=?
    `;
    db.query(
      sql,
      [
        full_name,
        phone,
        email,
        country,
        shipping_address,
        uid
      ],
      (err,result)=>{
        if(err){
          console.error(
            "❌ update-user error:",
            err
          );
          return res.status(500).json({
            success:false,
            error:"Database update failed"
          });
        }
        console.log(
          "✅ user updated"
        );
        return res.json({
          success:true,
          message:"User updated"
        });
      }
    );
  }
);

// get user info
app.get(
  "/register-backend/mw/api/get-user",
  (req,res)=>{

    const {username}=
      req.query;

    if(!username){

      return res.status(400).json({
        success:false,
        error:"Missing username"
      });
    }

    const sql=`
      SELECT
        username,
        uid,
        full_name,
        phone,
        email,
        country,
        shipping_address,
        muxed_wallet
      FROM mw_users
      WHERE username=?
      LIMIT 1
    `;

    db.query(
      sql,
      [username],
      (err,results)=>{

        if(err){

          console.error(err);

          return res.status(500).json({
            success:false,
            error:"Database error"
          });
        }

        if(
          !results||
          results.length===0
        ){

          return res.json({
            success:true,
            user:null
          });
        }

        return res.json({
          success:true,
          user:results[0]
        });
      }
    );
  }
);

// get balance
app.get(
  "/register-backend/mw/api/get-balance",
  (req,res)=>{

    const {username}=
      req.query;

    if(!username){

      return res.status(400).json({
        success:false,
        error:"Missing username"
      });
    }

    const sql=`
      SELECT balance
      FROM mw_users
      WHERE username=?
      LIMIT 1
    `;

    db.query(
      sql,
      [username],
      (err,results)=>{

        if(err){

          console.error(
            "❌ get-balance error:",
            err
          );

          return res.status(500).json({
            success:false,
            error:"Database error"
          });
        }

        if(
          !results||
          results.length===0
        ){

          return res.json({
            success:true,
            balance:0
          });
        }

        return res.json({
          success:true,
          balance:
            Number(
              results[0].balance||0
            )
        });
      }
    );
  }
);

// BUY PRODUCT
//
// payment_method:
// - balance : pay using internal balance
// - pi      : Pi Wallet payment already completed
// =====================================================

app.post(
  "/register-backend/mw/api/buy-product",
  (req, res) => {

    const {
      uid,
      username,
      product_id,
      product_name,
      amount,
      quantity = 1,
      payment_method = "balance",
      payment_id,
      txid
    } = req.body;


    console.log(
      "🛒 buy-product:",
      {
        uid,
        username,
        product_id,
        product_name,
        amount,
        quantity,
        payment_method,
        payment_id,
        txid
      }
    );


    // =================================================
    // VALIDATE COMMON DATA
    // =================================================

    if (
      !uid ||
      !username ||
      !product_id ||
      !amount
    ) {

      return res.status(400).json({
        success: false,
        error: "Missing required fields"
      });

    }


    const paymentAmount =
      Number(amount);


    if (
      !Number.isFinite(paymentAmount) ||
      paymentAmount <= 0
    ) {

      return res.status(400).json({
        success: false,
        error: "Invalid amount"
      });

    }


    // =================================================
    // PI WALLET PAYMENT
    // =================================================

    if (payment_method === "pi") {

      console.log(
        "🥧 Saving Pi Wallet order:",
        {
          payment_id,
          txid
        }
      );


      // Pi payment must contain real identifiers
      if (
        !payment_id ||
        !txid
      ) {

        return res.status(400).json({
          success: false,
          error:
            "Missing Pi payment ID or transaction ID"
        });

      }


      // -----------------------------------------------
      // SAVE ORDER
      //
      // IMPORTANT:
      // Do NOT subtract mw_users.balance here.
      // Pi payment has already been completed.
      // -----------------------------------------------

      const orderSql = `
        INSERT INTO mw_orders
        (
          uid,
          username,
          product_id,
          product_name,
          amount,
          payment_method,
          status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `;


      db.query(
        orderSql,
        [
          uid,
          username,
          product_id,
          product_name,
          paymentAmount,
          "pi",
          "paid"
        ],
        (orderErr, orderResult) => {

          if (orderErr) {

            console.error(
              "❌ save Pi order error:",
              orderErr
            );


            return res.status(500).json({
              success: false,
              error:
                "Failed to save Pi order"
            });

          }


          console.log(
            "✅ Pi order saved:",
            orderResult.insertId
          );


          return res.json({
            success: true,

            order_id:
              orderResult.insertId,

            payment_method:
              "pi",

            payment_id,

            txid
          });

        }
      );


      return;
    }


    // =================================================
    // BALANCE PAYMENT
    // =================================================

    if (
      payment_method !== "balance"
    ) {

      return res.status(400).json({
        success: false,
        error:
          "Invalid payment method"
      });

    }


    // =================================================
    // GET CURRENT BALANCE
    // =================================================

    const balanceSql = `
      SELECT balance
      FROM mw_users
      WHERE uid = ?
      LIMIT 1
    `;


    db.query(
      balanceSql,
      [uid],
      (balanceErr, balanceResults) => {

        if (balanceErr) {

          console.error(
            "❌ balance error:",
            balanceErr
          );


          return res.status(500).json({
            success: false,
            error:
              "Database error"
          });

        }


        if (
          !balanceResults ||
          balanceResults.length === 0
        ) {

          return res.status(404).json({
            success: false,
            error:
              "User not found"
          });

        }


        const currentBalance =
          Number(
            balanceResults[0].balance || 0
          );


        // =============================================
        // CHECK BALANCE
        // =============================================

        if (
          currentBalance <
          paymentAmount
        ) {

          return res.json({
            success: false,

            error:
              "INSUFFICIENT_BALANCE",

            balance:
              currentBalance
          });

        }


        const newBalance =
          currentBalance -
          paymentAmount;


        // =============================================
        // UPDATE BALANCE
        // =============================================

        const updateSql = `
          UPDATE mw_users
          SET balance = ?
          WHERE uid = ?
        `;


        db.query(
          updateSql,
          [
            newBalance,
            uid
          ],
          (updateErr) => {

            if (updateErr) {

              console.error(
                "❌ update balance error:",
                updateErr
              );


              return res.status(500).json({
                success: false,
                error:
                  "Balance update failed"
              });

            }


            // =========================================
            // SAVE BALANCE ORDER
            // =========================================
            const orderSql = `
              INSERT INTO mw_orders
              (
                uid,
                username,
                product_id,
                product_name,
                amount,
                payment_method,
                status
              )
              VALUES (?, ?, ?, ?, ?, ?, ?)
            `;


            db.query(
              orderSql,
              [
                uid,
                username,
                product_id,
                product_name,
                paymentAmount,
                "balance",
                "paid"
              ],
              (
                orderErr,
                orderResult
              ) => {

                if (orderErr) {

                  console.error(
                    "❌ save balance order error:",
                    orderErr
                  );


                  return res.status(500).json({
                    success: false,
                    error:
                      "Failed to save order"
                  });

                }


                console.log(
                  "✅ Balance purchase success:",
                  orderResult.insertId
                );


                return res.json({
                  success: true,

                  order_id:
                    orderResult.insertId,

                  payment_method:
                    "balance",

                  balance:
                    newBalance
                });

              }
            );

          }
        );

      }
    );

  }
);

// count user orders
app.get(
  "/register-backend/mw/api/count-orders",
  (req,res)=>{

    const {username}=
      req.query;

    if(!username){

      return res.status(400).json({
        success:false,
        error:"Missing username"
      });
    }

    const sql=`
      SELECT COUNT(*) AS total
      FROM mw_orders
      WHERE username=?
    `;

    db.query(
      sql,
      [username],
      (err,results)=>{

        if(err){

          console.error(
            "❌ count-orders error:",
            err
          );

          return res.status(500).json({
            success:false,
            error:"Database error"
          });
        }

        return res.json({
          success:true,
          total:
            Number(
              results[0].total||0
            )
        });
      }
    );
  }
);

// get user orders
app.get(
  "/register-backend/mw/api/get-orders",
  (req,res)=>{

    const {username}=
      req.query;

    if(!username){

      return res.status(400).json({
        success:false,
        error:"Missing username"
      });
    }

    const sql=`
      SELECT
        id,
        product_name,
        amount,
        status,
        payment_method,
        created_at
      FROM mw_orders
      WHERE username=?
      ORDER BY id DESC
    `;

    db.query(
      sql,
      [username],
      (err,results)=>{

        if(err){

          console.error(err);

          return res.status(500).json({
            success:false,
            error:"Database error"
          });
        }

        return res.json({
          success:true,
          orders:results
        });
      }
    );
  }
);

app.get(
  "/register-backend/mw/api/products",
  (req,res)=>{

    db.query(
      `
      SELECT *
      FROM mw_products
      WHERE status='active'
      ORDER BY created_at DESC
      `,
      (err,result)=>{

        if(err){

          console.error(err);

          return res.status(500).json({
            success:false
          });
        }

        const products =
          result.map(
            (p)=>({

              id:p.id,

              name:p.name,

              category:p.category,

              price:Number(
                p.price
              ),

              image:p.image,

              description:
                p.description,

              longDescription:
                p.long_description,

              specs:
                JSON.parse(
                  p.specs||"[]"
                ),

              rating:Number(
                p.rating||0
              ),

              reviews:Number(
                p.reviews||0
              ),

              inStock:
                p.stock_quantity>0 &&
                p.status==="active",

              stockQuantity:
                Number(
                  p.stock_quantity||0
                ),

              status:
                p.status,

              piProductId:
                p.pi_product_id,
            })
          );

        res.json({
          success:true,
          products
        });
      }
    );
  }
);

app.get(
  "/register-backend/mw/api/product/:id",
  (req,res)=>{

    const { id } =
      req.params;

    db.query(
      `
      SELECT *
      FROM mw_products
      WHERE id=?
      LIMIT 1
      `,
      [String(id)],
      (err,result)=>{

        if(err){

          console.error(err);

          return res.status(500).json({
            success:false,
            error:"Database error"
          });
        }

        if(
          !result ||
          result.length===0
        ){

          return res.json({
            success:false,
            error:"Product not found"
          });
        }

        const p =
          result[0];

        return res.json({

          success:true,

          product:{

            id:p.id,

            name:p.name,

            category:p.category,

            price:Number(
              p.price||0
            ),

            image:p.image,

            description:
              p.description,

            longDescription:
              p.long_description,

            specs:
              JSON.parse(
                p.specs||"[]"
              ),

            rating:Number(
              p.rating||0
            ),

            reviews:Number(
              p.reviews||0
            ),

            inStock:
              Number(
                p.stock_quantity||0
              )>0,

            stockQuantity:
              Number(
                p.stock_quantity||0
              ),

            status:
              p.status,

            piProductId:
              p.pi_product_id,
          }
        });
      }
    );
  }
);

//Lưu đối tác
app.post(
  "/register-backend/mw/api/save-partner",
  (req,res)=>{

    const{
      uid,
      username,
      name,
      phone,
      email,
      country,
      address
    }=req.body;

    if(
      !uid||
      !username
    ){

      return res.status(400).json({
        success:false,
        error:"Missing uid or username"
      });
    }

    const sql=`
      INSERT INTO mw_partners
      (
        uid,
        username,
        name,
        phone,
        email,
        country,
        address
      )
      VALUES(?,?,?,?,?,?,?)
      ON DUPLICATE KEY UPDATE

        username=VALUES(username),
        name=VALUES(name),
        phone=VALUES(phone),
        email=VALUES(email),
        country=VALUES(country),
        address=VALUES(address)
    `;

    db.query(
      sql,
      [
        uid,
        username,
        name,
        phone,
        email,
        country,
        address
      ],
      (err,result)=>{

        if(err){

          console.error(
            "❌ save partner error:",
            err
          );

          return res.status(500).json({
            success:false,
            error:"Database error"
          });
        }

        return res.json({
          success:true,
          message:"Partner saved"
        });
      }
    );
  }
);

//Load đối tác
app.get(
  "/register-backend/mw/api/get-partner",
  (req,res)=>{

    const{
      username
    }=req.query;

    if(!username){

      return res.status(400).json({
        success:false,
        error:"Missing username"
      });
    }

    const sql=`
      SELECT *
      FROM mw_partners
      WHERE username=?
      LIMIT 1
    `;

    db.query(
      sql,
      [username],
      (err,result)=>{

        if(err){

          console.error(
            "❌ get partner error:",
            err
          );

          return res.status(500).json({
            success:false,
            error:"Database error"
          });
        }

        if(
          !result||
          result.length===0
        ){

          return res.json({
            success:false,
            error:"Partner not found"
          });
        }

        return res.json({
          success:true,
          partner:result[0]
        });
      }
    );
  }
);

// SAVE PRODUCT
app.post(
  "/register-backend/mw/api/save-product",
  (req,res)=>{

    const{

      id,
      name,
      category,
      price,
      image,
      description,
      long_description,
      specs,
      stock_quantity,
      in_stock,
      status,
      username,
      uid

    }=req.body;

    if(
      !id||
      !name||
      !price
    ){

      return res.status(400).json({
        success:false,
        error:"Missing required fields"
      });
    }

    const sql=`
      INSERT INTO mw_products(

        id,
        name,
        category,
        price,
        image,
        description,
        long_description,
        specs,
        stock_quantity,
        in_stock,
        status,
        username,
        uid

      )
      VALUES(
        ?,?,?,?,?,?,?,?,?,?,?,?,?
      )

      ON DUPLICATE KEY UPDATE

        name=VALUES(name),
        category=VALUES(category),
        price=VALUES(price),
        image=VALUES(image),
        description=VALUES(description),
        long_description=VALUES(long_description),
        specs=VALUES(specs),
        stock_quantity=VALUES(stock_quantity),
        in_stock=VALUES(in_stock),
        status=VALUES(status),
        username=VALUES(username),
        uid=VALUES(uid)
    `;

    db.query(
      sql,
      [

        id,
        name,
        category,
        price,
        image,
        description,
        long_description,

        JSON.stringify(
          specs||[]
        ),

        stock_quantity,
        in_stock,
        status,
        username,
        uid

      ],

      (err,result)=>{

        if(err){

          console.error(
            "❌ save product error:",
            err
          );

          return res.status(500).json({
            success:false,
            error:"Database error"
          });
        }

        return res.json({
          success:true,
          message:"Product saved"
        });
      }
    );
  }
);

// DELETE PRODUCT
app.delete(
  "/register-backend/mw/api/delete-product/:id",
  (req,res)=>{

    const{
      id
    }=req.params;

    const sql=`
      UPDATE mw_products
      SET status='hidden'
      WHERE id=?
    `;

    db.query(
      sql,
      [id],
      (err,result)=>{

        if(err){

          console.error(
            "❌ delete product error:",
            err
          );

          return res.status(500).json({
            success:false,
            error:"Database error"
          });
        }

        return res.json({
          success:true,
          message:"Product hidden"
        });
      }
    );
  }
);

// GET PARTNER PRODUCTS
app.get(
  "/register-backend/mw/api/partner-products",
  (req,res)=>{

    const{
      username
    }=req.query;

    if(!username){

      return res.status(400).json({
        success:false,
        error:"Missing username"
      });
    }

    const sql=`
      SELECT *
      FROM mw_products
      WHERE username=?
      ORDER BY created_at DESC
    `;

    db.query(
      sql,
      [username],
      (err,result)=>{

        if(err){

          console.error(
            "❌ partner products error:",
            err
          );

          return res.status(500).json({
            success:false,
            error:"Database error"
          });
        }

        const products =
          result.map((p)=>({

          ...p,

          price:
            Number(p.price||0),

          rating:
            Number(p.rating||0),

          reviews:
            Number(p.reviews||0),

          specs:
            p.specs
            ?JSON.parse(p.specs)
            :[],

          stockQuantity:
            Number(
              p.stock_quantity||0
            ),

          inStock:
          !!p.in_stock,
        }));

        return res.json({
          success:true,
          products
        });
      }
    );
  }
);

// =============================
// GET PENDING PRODUCTS
// =============================
app.get(
  "/register-backend/mw/api/pending-products",
  (req,res)=>{

    const sql = `
      SELECT
        id,
        uid,
        username,
        name,
        category,
        price,
        image,
        description,
        long_description,
        specs,
        rating,
        reviews,
        in_stock,
        pi_product_id,
        created_at,
        status,
        stock_quantity
      FROM mw_products
      WHERE status='pending'
      ORDER BY created_at DESC
    `;

    db.query(
      sql,
      (err,result)=>{

        if(err){

          console.error(
            "❌ pending products error:",
            err
          );

          return res.status(500).json({
            success:false,
            error:"Load pending products failed"
          });
        }

        const products =
          result.map((p)=>({

            ...p,

            price:
              Number(p.price||0),

            rating:
              Number(p.rating||0),

            reviews:
              Number(p.reviews||0),

            specs:
              p.specs
              ?JSON.parse(p.specs)
              :[],

            stockQuantity:
              Number(
                p.stock_quantity||0
              ),

            inStock:
              !!p.in_stock,
          }));

        return res.json({
          success:true,
          products
        });
      }
    );
  }
);

// =============================
// ACTIVE PRODUCT
// =============================
app.post(
  "/register-backend/mw/api/active-product",
  (req,res)=>{

    const {
      id
    } = req.body;

    if(!id){

      return res.status(400).json({
        success:false,
        error:"Missing product id"
      });
    }

    const sql = `
      UPDATE mw_products
      SET status='active'
      WHERE id=?
    `;

    db.query(
      sql,
      [id],
      (err,result)=>{

        if(err){

          console.error(
            "❌ active product error:",
            err
          );

          return res.status(500).json({
            success:false,
            error:"Database update failed"
          });
        }

        return res.json({
          success:true,
          message:"Product activated"
        });
      }
    );
  }
);

// =============================
// EDIT PRODUCT
// =============================
app.post(
  "/register-backend/mw/api/edit-product",
  (req,res)=>{

    const {
      id,
      name,
      price,
      description
    } = req.body;

    if(
      !id||
      !name||
      !price
    ){

      return res.status(400).json({
        success:false,
        error:"Missing fields"
      });
    }

    const sql = `
      UPDATE mw_products
      SET
        name=?,
        price=?,
        description=?,
        status='pending'
      WHERE id=?
    `;

    db.query(
      sql,
      [
        name,
        price,
        description,
        id
      ],
      (err,result)=>{

        if(err){

          console.error(
            "❌ edit product error:",
            err
          );

          return res.status(500).json({
            success:false,
            error:"Database update failed"
          });
        }

        return res.json({
          success:true,
          message:"Product updated"
        });
      }
    );
  }
);

/*
// ===============================
// PI MUXED WATCHER
// ===============================
// ===== Stellar SDK =====
const horizonServer =
  new StellarSdk.Horizon.Server(
    "https://api.testnet.minepi.com"
  );

const ADMIN_WALLET =
  "GAUI2USYXS2N4DIRDPJA7JZRSE52GOD6FBOO7ODMHZ3UARXL5QZO7AAO";

const TG_BOT_TOKEN =
  process.env.TG_BOT_TOKEN;

const TG_CHAT_ID =
  process.env.TG_CHAT_ID;

// ===============================
// TELEGRAM
// ===============================

async function sendTelegram(
  message
){

  try{

    await fetch(
      `https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`,
      {
        method:"POST",

        headers:{
          "Content-Type":
            "application/json",
        },

        body:JSON.stringify({

          chat_id:
            TG_CHAT_ID,

          text:
            message,
        }),
      }
    );

  }catch(err){

    console.error(
      "❌ Telegram error:",
      err
    );
  }
}

// ===============================
// SCAN DEPOSITS
// ===============================

async function startMuxedWatcher(){

  console.log(
    "🚀 realtime muxed watcher started"
  );

  horizonServer
    .payments()
    .forAccount(
      ADMIN_WALLET
    )
    .cursor("now")
    .stream({

      onmessage:(
        payment
      )=>{

        try{

          // only payment
          if(
            payment.type!==
            "payment"
          ) return;

          const muxedWallet =
            payment.to_muxed ||
            payment.to;

          if(
            !muxedWallet
          ) return;

          // only muxed
          if(
            !muxedWallet.startsWith(
              "M"
            )
          ) return;

          const txid =
            payment.transaction_hash;

          const amount =
            Number(
              payment.amount
            );

          console.log({
            txid,
            muxedWallet,
            amount
          });

          // already exists?
          db.query(
            `
            SELECT id
            FROM mw_deposits
            WHERE txid=?
            LIMIT 1
            `,
            [txid],

            (
              checkErr,
              checkRows
            )=>{

              if(checkErr){

                console.error(
                  "❌ check error:",
                  checkErr
                );

                return;
              }

              if(
                checkRows.length>0
              ){

                console.log(
                  "⏩ already processed"
                );

                return;
              }

              // find user
              db.query(
                `
                SELECT *
                FROM mw_users
                WHERE muxed_wallet=?
                LIMIT 1
                `,
                [muxedWallet],

                (
                  userErr,
                  users
                )=>{

                  if(userErr){

                    console.error(
                      "❌ user query error:",
                      userErr
                    );

                    return;
                  }

                  if(
                    users.length===0
                  ){

                    console.log(
                      "⚠️ no user found"
                    );

                    return;
                  }

                  const user =
                    users[0];

                  console.log(
                    "👤 user found:",
                    user.username
                  );

                  // save deposit
                  db.query(
                    `
                    INSERT INTO mw_deposits
                    (
                      txid,
                      username,
                      uid,
                      muxed_wallet,
                      amount
                    )
                    VALUES (?,?,?,?,?)
                    `,
                    [
                      txid,
                      user.username,
                      user.uid,
                      muxedWallet,
                      amount
                    ],

                    (
                      saveErr
                    )=>{

                      if(saveErr){

                        console.error(
                          "❌ insert error:",
                          saveErr
                        );

                        return;
                      }

                      console.log(
                        "✅ deposit saved"
                      );

                      // update balance
                      db.query(
                        `
                        UPDATE mw_users
                        SET balance=
                          balance+?
                        WHERE uid=?
                        `,
                        [
                          amount,
                          user.uid
                        ],

                        async(
                          updateErr
                        )=>{

                          if(updateErr){

                            console.error(
                              "❌ balance update error:",
                              updateErr
                            );

                            return;
                          }

                          console.log(
                            "✅ balance updated"
                          );

                          // telegram
                          await sendTelegram(
                          `💰 NEW PI DEPOSIT

                          👤 Username
                          ${user.username}

                          💵 Amount
                          ${amount} Pi

                          🏦 Wallet
                          ${muxedWallet}

                          🔗 Txid
                          ${txid}
                          `
                          );

                          console.log(
                            "📨 telegram sent"
                          );
                        }
                      );
                    }
                  );
                }
              );
            }
          );

        }catch(err){

          console.error(
            "❌ stream error:",
            err
          );
        }
      },

      onerror:(err)=>{

        console.error(
          "❌ stream crashed:",
          err
        );

        // auto restart
        setTimeout(
          startMuxedWatcher,
          5000
        );
      }
    });
}

// ===============================
// START WATCHER
// ===============================

startMuxedWatcher();

console.log(
  "🚀 Pi muxed watcher started"
);
*/

app.post(
  "/register-backend/api/votely/vt/purchase/approve",
  verifyVotelyServiceRequest,
  limitVotelyRequests(30, 60 * 1000, (req) => `purchase-approve:${req.votelyUserUid}`),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const { accessToken, paymentId, packageId } = req.body || {};

    if (
      !uid ||
      typeof paymentId !== "string" ||
      !paymentId.trim() ||
      paymentId.length > 191 ||
      typeof packageId !== "string" ||
      !VOTELY_VT_PACKAGES[packageId]
    ) {
      return res.status(400).json({ success: false, error: "Invalid purchase request" });
    }

    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);
      const pack = VOTELY_VT_PACKAGES[packageId];

      // Always read the authoritative payment from Pi before approving.
      const payment = await votelyPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
      if (!validateVotelyPiPayment(payment, paymentId, uid, packageId)) {
        return res.status(400).json({
          success: false,
          error: "Payment details do not match the selected VT package"
        });
      }

      const [existingRows] = await votelyDb.query(
        `SELECT id, user_id, package_id, amount_pi, vt_amount, status
         FROM votely_vt_purchases
         WHERE payment_id = ?
         LIMIT 1`,
        [paymentId]
      );

      if (existingRows.length) {
        const existing = existingRows[0];
        if (
          Number(existing.user_id) !== Number(user.id) ||
          existing.package_id !== packageId ||
          Number(existing.vt_amount) !== pack.vtAmount ||
          Number(existing.amount_pi) !== pack.amountPi
        ) {
          return res.status(409).json({ success: false, error: "Payment ID is already linked to another purchase" });
        }
        if (existing.status === "completed") {
          return res.json({ success: true, approved: true, completed: true, alreadyProcessed: true });
        }
      } else {
        try {
          await votelyDb.query(
            `INSERT INTO votely_vt_purchases
              (user_id, payment_id, package_id, amount_pi, vt_amount, status, pi_metadata)
             VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
            [user.id, paymentId, packageId, pack.amountPi, pack.vtAmount, JSON.stringify(payment.metadata || {})]
          );
        } catch (insertError) {
          if (insertError.code !== "ER_DUP_ENTRY") throw insertError;
          return res.status(409).json({ success: false, error: "This payment is already being processed" });
        }
      }

      if (payment.status?.developer_approved) {
        await votelyDb.query(
          `UPDATE votely_vt_purchases
           SET status = 'approved', approved_at = COALESCE(approved_at, UTC_TIMESTAMP())
           WHERE payment_id = ? AND status = 'pending'`,
          [paymentId]
        );
        return res.json({ success: true, approved: true, alreadyApproved: true });
      }

      await votelyPiRequest(`/payments/${encodeURIComponent(paymentId)}/approve`, {
        method: "POST",
        body: JSON.stringify({})
      });

      await votelyDb.query(
        `UPDATE votely_vt_purchases
         SET status = 'approved', approved_at = COALESCE(approved_at, UTC_TIMESTAMP())
         WHERE payment_id = ? AND status IN ('pending', 'approved')`,
        [paymentId]
      );

      return res.json({ success: true, approved: true });
    } catch (error) {
      return sendVotelyApiError(res, error, "Unable to approve the Pi payment");
    }
  }
);

// -----------------------------------------------------
// B. PURCHASE COMPLETION + ATOMIC VT CREDIT
// POST /register-backend/api/votely/vt/purchase/complete
// -----------------------------------------------------

app.post(
  "/register-backend/api/votely/vt/purchase/complete",
  verifyVotelyServiceRequest,
  limitVotelyRequests(30, 60 * 1000, (req) => `purchase-complete:${req.votelyUserUid}`),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const { accessToken, paymentId, txid, packageId } = req.body || {};

    if (
      !uid ||
      typeof paymentId !== "string" || !paymentId.trim() || paymentId.length > 191 ||
      typeof txid !== "string" || !txid.trim() || txid.length > 191 ||
      typeof packageId !== "string" || !VOTELY_VT_PACKAGES[packageId]
    ) {
      return res.status(400).json({ success: false, error: "Invalid payment completion request" });
    }

    let conn;
    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);
      const pack = VOTELY_VT_PACKAGES[packageId];

      const [purchases] = await votelyDb.query(
        `SELECT id, user_id, package_id, amount_pi, vt_amount, status, txid
         FROM votely_vt_purchases
         WHERE payment_id = ?
         LIMIT 1`,
        [paymentId]
      );

      if (!purchases.length) {
        return res.status(404).json({ success: false, error: "Purchase record not found. Payment approval may not have completed." });
      }

      const purchase = purchases[0];
      if (
        Number(purchase.user_id) !== Number(user.id) ||
        purchase.package_id !== packageId ||
        Number(purchase.amount_pi) !== pack.amountPi ||
        Number(purchase.vt_amount) !== pack.vtAmount
      ) {
        return res.status(409).json({ success: false, error: "Payment does not match the stored purchase" });
      }

      if (purchase.status === "completed") {
        const [accountRows] = await votelyDb.query(
          "SELECT balance FROM votely_vt_accounts WHERE user_id = ? LIMIT 1",
          [user.id]
        );
        return res.json({
          success: true,
          credited: true,
          alreadyProcessed: true,
          earned: pack.vtAmount,
          balance: accountRows[0]?.balance ?? 0
        });
      }

      // Re-fetch payment details and compare them with the server-side purchase record.
      const piPayment = await votelyPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
      if (!validateVotelyPiPayment(piPayment, paymentId, uid, packageId)) {
        return res.status(400).json({ success: false, error: "Pi payment verification failed" });
      }
      if (piPayment.transaction?.txid && piPayment.transaction.txid !== txid) {
        return res.status(400).json({ success: false, error: "Transaction ID does not match the Pi payment" });
      }
      if (purchase.txid && purchase.txid !== txid) {
        return res.status(409).json({ success: false, error: "This purchase is already linked to a different transaction" });
      }

      // Pi completion is authoritative. If a retry arrives after Pi completed it,
      // accept only when Pi's payment record confirms the same verified transaction.
      let completion;
      try {
        completion = await votelyPiRequest(`/payments/${encodeURIComponent(paymentId)}/complete`, {
          method: "POST",
          body: JSON.stringify({ txid })
        });
      } catch (completionError) {
        const refreshed = await votelyPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
        const isAlreadyCompleted = Boolean(
          refreshed.status?.developer_completed &&
          refreshed.transaction?.verified &&
          refreshed.transaction?.txid === txid
        );
        if (!isAlreadyCompleted) throw completionError;
        completion = refreshed;
      }

      if (
        completion?.status?.developer_completed !== true ||
        completion?.transaction?.verified !== true ||
        completion?.transaction?.txid !== txid
      ) {
        const refreshed = await votelyPiRequest(`/payments/${encodeURIComponent(paymentId)}`);
        if (
          refreshed.status?.developer_completed !== true ||
          refreshed.transaction?.verified !== true ||
          refreshed.transaction?.txid !== txid
        ) {
          const error = new Error("Pi has not confirmed payment completion yet");
          error.statusCode = 409;
          throw error;
        }
      }

      conn = await votelyDb.getConnection();
      await conn.beginTransaction();

      const [lockedPurchases] = await conn.query(
        `SELECT id, user_id, package_id, vt_amount, status, txid
         FROM votely_vt_purchases
         WHERE payment_id = ?
         FOR UPDATE`,
        [paymentId]
      );

      if (!lockedPurchases.length) {
        await conn.rollback();
        return res.status(404).json({ success: false, error: "Purchase record not found" });
      }

      const lockedPurchase = lockedPurchases[0];
      if (lockedPurchase.status === "completed") {
        const [accountRows] = await conn.query(
          "SELECT balance FROM votely_vt_accounts WHERE user_id = ? LIMIT 1",
          [user.id]
        );
        await conn.commit();
        return res.json({
          success: true,
          credited: true,
          alreadyProcessed: true,
          earned: pack.vtAmount,
          balance: accountRows[0]?.balance ?? 0
        });
      }

      if (lockedPurchase.status !== "approved" && lockedPurchase.status !== "pending") {
        await conn.rollback();
        return res.status(409).json({ success: false, error: "Purchase is not in an approvable state" });
      }

      await conn.query(
        `INSERT IGNORE INTO votely_vt_accounts (user_id, balance) VALUES (?, 0)`,
        [user.id]
      );

      const [accountRows] = await conn.query(
        `SELECT balance FROM votely_vt_accounts WHERE user_id = ? FOR UPDATE`,
        [user.id]
      );
      const currentBalance = BigInt(accountRows[0].balance);
      const newBalance = currentBalance + BigInt(pack.vtAmount);

      await conn.query(
        `UPDATE votely_vt_accounts SET balance = ? WHERE user_id = ?`,
        [newBalance.toString(), user.id]
      );

      await conn.query(
        `INSERT INTO votely_vt_ledger
          (user_id, amount, balance_after, transaction_type, reference_id,
           idempotency_key, description, metadata)
         VALUES (?, ?, ?, 'vt_purchase', ?, ?, ?, ?)`,
        [
          user.id,
          pack.vtAmount,
          newBalance.toString(),
          paymentId,
          `vt_purchase:${paymentId}`,
          `Purchased ${pack.vtAmount} VT with Pi`,
          JSON.stringify({ paymentId, txid, packageId, amountPi: pack.amountPi })
        ]
      );

      await conn.query(
        `UPDATE votely_vt_purchases
         SET status = 'completed', txid = ?, completed_at = UTC_TIMESTAMP()
         WHERE id = ?`,
        [txid, lockedPurchase.id]
      );

      await conn.commit();

      return res.json({
        success: true,
        credited: true,
        earned: pack.vtAmount,
        balance: newBalance.toString()
      });
    } catch (error) {
      if (conn) {
        try { await conn.rollback(); } catch (_) {}
      }
      return sendVotelyApiError(res, error, "Unable to complete the VT purchase");
    } finally {
      if (conn) conn.release();
    }
  }
);

// -----------------------------------------------------
// C. REWARDED AD VERIFICATION + DAILY LIMIT
// POST /register-backend/api/votely/vt/reward-ad
// Body: { accessToken, adId }
// -----------------------------------------------------

app.post(
  "/register-backend/api/votely/vt/reward-ad",
  verifyVotelyServiceRequest,
  limitVotelyRequests(20, 60 * 1000, (req) => `reward-ad:${req.votelyUserUid}`),
  async (req, res) => {
    if (process.env.VOTELY_AD_REWARD_MODE !== "temporary") {
      return res.status(503).json({
        success: false,
        rewarded: false,
        error: "Temporary rewarded ads are currently disabled"
      });
    }

    const uid = req.votelyUserUid;
    const { accessToken, claimId } = req.body || {};

    if (
      !uid ||
      typeof claimId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claimId)
    ) {
      return res.status(400).json({ success: false, rewarded: false, error: "Invalid temporary rewarded ad claim" });
    }

    let conn;
    try {
      // Authenticate the real Pi account, but do not claim Pi independently
      // verified the ad. In temporary mode we rely on the client SDK signal.
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);

      conn = await votelyDb.getConnection();
      await conn.query("SET time_zone = '+00:00'");
      await conn.beginTransaction();

      const [lockedUsers] = await conn.query(
        `SELECT id, status FROM votely_users WHERE id = ? FOR UPDATE`,
        [user.id]
      );
      if (!lockedUsers.length || lockedUsers[0].status !== "active") {
        await conn.rollback();
        return res.status(403).json({ success: false, rewarded: false, error: "Votely account is unavailable" });
      }

      const [existing] = await conn.query(
        `SELECT id FROM votely_ad_rewards
         WHERE provider = 'pi_network' AND provider_transaction_id = ? LIMIT 1`,
        [`temporary:${claimId}`]
      );
      if (existing.length) {
        await conn.rollback();
        return res.status(409).json({ success: false, rewarded: false, error: "This reward request has already been processed" });
      }

      const [dailyRows] = await conn.query(
        `SELECT COUNT(*) AS watched FROM votely_ad_rewards
         WHERE user_id = ? AND provider = 'pi_network'
           AND status = 'approved' AND created_at >= UTC_DATE()`,
        [user.id]
      );
      const watched = Number(dailyRows[0]?.watched || 0);
      if (watched >= 5) {
        await conn.rollback();
        return res.status(429).json({
          success: false, rewarded: false, error: "Daily rewarded ad limit reached",
          watched, dailyLimit: 5
        });
      }

      await conn.query(
        `INSERT INTO votely_ad_rewards
          (user_id, provider, provider_transaction_id, reward_amount, status, verified_at)
         VALUES (?, 'pi_network', ?, 1, 'approved', NULL)`,
        [user.id, `temporary:${claimId}`]
      );

      await conn.query(
        `INSERT IGNORE INTO votely_vt_accounts (user_id, balance) VALUES (?, 0)`,
        [user.id]
      );
      const [accountRows] = await conn.query(
        `SELECT balance FROM votely_vt_accounts WHERE user_id = ? FOR UPDATE`,
        [user.id]
      );
      const newBalance = BigInt(accountRows[0].balance) + 1n;
      await conn.query(
        `UPDATE votely_vt_accounts SET balance = ? WHERE user_id = ?`,
        [newBalance.toString(), user.id]
      );

      await conn.query(
        `INSERT INTO votely_vt_ledger
          (user_id, amount, balance_after, transaction_type, reference_id,
           idempotency_key, description, metadata)
         VALUES (?, 1, ?, 'ad_reward', ?, ?,
           'Temporary rewarded ad credit (Pi SDK completion signal; not Pi-verified)', ?)`,
        [
          user.id,
          newBalance.toString(),
          `temporary:${claimId}`,
          `ad_reward:temporary:${claimId}`,
          JSON.stringify({
            provider: "pi_network",
            rewardMode: "temporary_sdk_signal",
            piVerified: false,
            claimId
          })
        ]
      );

      const newWatched = watched + 1;
      await conn.commit();
      return res.json({
        success: true,
        rewarded: true,
        rewardMode: "temporary_sdk_signal",
        piVerified: false,
        earned: 1,
        watched: newWatched,
        dailyLimit: 5,
        balance: newBalance.toString()
      });
    } catch (error) {
      if (conn) {
        try { await conn.rollback(); } catch (_) {}
      }
      if (error.code === "ER_DUP_ENTRY") {
        return res.status(409).json({ success: false, rewarded: false, error: "This reward request has already been processed" });
      }
      return sendVotelyApiError(res, error, "Unable to process the temporary rewarded ad");
    } finally {
      if (conn) conn.release();
    }
  }
);


// -----------------------------------------------------
// D. REWARDED AD DAILY STATUS
// POST /register-backend/api/votely/vt/reward-ad/status
// Body: { accessToken }
// -----------------------------------------------------

app.post(
  "/register-backend/api/votely/vt/reward-ad/status",
  verifyVotelyServiceRequest,
  limitVotelyRequests(60, 60 * 1000, (req) => `reward-ad-status:${req.votelyUserUid}`),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const { accessToken } = req.body || {};

    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);

      const [rows] = await votelyDb.query(
        `SELECT COUNT(*) AS watched
         FROM votely_ad_rewards
         WHERE user_id = ?
           AND provider = 'pi_network'
           AND status = 'approved'
           AND created_at >= UTC_DATE()`,
        [user.id]
      );

      const watched = Number(rows[0]?.watched || 0);
      return res.json({
        success: true,
        watched,
        dailyLimit: 5,
        remaining: Math.max(0, 5 - watched)
      });
    } catch (error) {
      return sendVotelyApiError(res, error, "Unable to load rewarded ad status");
    }
  }
);

// -----------------------------------------------------
// E. AUTHENTICATED WALLET SUMMARY
// POST /register-backend/api/votely/vt/wallet
// Returns authoritative balance, recent ledger, and UTC daily ad usage.
// -----------------------------------------------------

app.post(
  "/register-backend/api/votely/vt/wallet",
  verifyVotelyServiceRequest,
  limitVotelyRequests(60, 60 * 1000, (req) => `wallet-summary:${req.votelyUserUid}`),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const { accessToken } = req.body || {};
    let conn;

    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);

      conn = await votelyDb.getConnection();
      await conn.query("SET time_zone = '+00:00'");

      const [accountRows] = await conn.query(
        `SELECT balance
         FROM votely_vt_accounts
         WHERE user_id = ?
         LIMIT 1`,
        [user.id]
      );

      const [ledgerRows] = await conn.query(
        `SELECT id, amount, balance_after AS balanceAfter,
                transaction_type AS transactionType,
                reference_id AS referenceId,
                description, metadata, created_at AS createdAt
         FROM votely_vt_ledger
         WHERE user_id = ?
         ORDER BY id DESC
         LIMIT 20`,
        [user.id]
      );

      const [adRows] = await conn.query(
        `SELECT COUNT(*) AS watched
         FROM votely_ad_rewards
         WHERE user_id = ?
           AND provider = 'pi_network'
           AND status = 'approved'
           AND created_at >= UTC_DATE()`,
        [user.id]
      );

      const watched = Number(adRows[0]?.watched || 0);
      const dailyLimit = 5;

      return res.json({
        success: true,
        balance: String(accountRows[0]?.balance ?? 0),
        entries: ledgerRows,
        ads: {
          watched,
          dailyLimit,
          remaining: Math.max(0, dailyLimit - watched)
        }
      });
    } catch (error) {
      return sendVotelyApiError(res, error, "Unable to load the Votely wallet");
    } finally {
      if (conn) conn.release();
    }
  }
);

// -----------------------------------------------------
// VOTELY - CREATE POLL (ATOMIC VT DEBIT)
// POST /register-backend/api/votely/polls
// -----------------------------------------------------

const VOTELY_POLL_LIMITS = Object.freeze({
  title: 140,
  description: 2000,
  minOptions: 2,
  maxOptions: 6,
  optionId: 100,
  optionText: 60,
  maxDurationMs: 365 * 24 * 60 * 60 * 1000
});
const VOTELY_UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VOTELY_ISO_WITH_TIMEZONE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i;

function createVotelyPollError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function normalizeVotelyCreatePollPayload(body) {
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const rawDescription = body?.description;
  const description = rawDescription === null || rawDescription === undefined
    ? null
    : typeof rawDescription === "string" ? rawDescription.trim() || null : null;
  const idempotencyKey = typeof body?.idempotencyKey === "string"
    ? body.idempotencyKey.trim()
    : "";
  const rawBoostAmount = body?.boostAmount;
  const boostAmountNumber = typeof rawBoostAmount === "number"
    ? rawBoostAmount
    : (typeof rawBoostAmount === "string" && /^\d+$/.test(rawBoostAmount.trim())
      ? Number(rawBoostAmount.trim())
      : NaN);
  if (!Number.isSafeInteger(boostAmountNumber) || boostAmountNumber < 0 || boostAmountNumber > 10) {
    throw createVotelyPollError(400, "INVALID_BOOST_AMOUNT", "boostAmount must be a whole number between 0 and 10 VT");
  }
  const boostAmount = BigInt(boostAmountNumber);
  const totalCost = 1n + boostAmount;
  const rawEndsAt = typeof body?.endsAt === "string" ? body.endsAt.trim() : "";
  const rawOptions = body?.options;

  if (!title || title.length > VOTELY_POLL_LIMITS.title) {
    throw createVotelyPollError(400, "INVALID_TITLE", "Title must be between 1 and 140 characters");
  }
  if (rawDescription !== null && rawDescription !== undefined && typeof rawDescription !== "string") {
    throw createVotelyPollError(400, "INVALID_DESCRIPTION", "Description must be a string or null");
  }
  if (description && description.length > VOTELY_POLL_LIMITS.description) {
    throw createVotelyPollError(400, "INVALID_DESCRIPTION", "Description must not exceed 2000 characters");
  }
  if (!VOTELY_UUID_V4_RE.test(idempotencyKey)) {
    throw createVotelyPollError(400, "INVALID_IDEMPOTENCY_KEY", "Idempotency-Key must be a UUID v4");
  }
  if (!VOTELY_ISO_WITH_TIMEZONE_RE.test(rawEndsAt)) {
    throw createVotelyPollError(400, "INVALID_ENDS_AT", "endsAt must be an ISO-8601 timestamp with timezone");
  }

  const endsAtMs = Date.parse(rawEndsAt);
  const now = Date.now();
  if (!Number.isFinite(endsAtMs) || endsAtMs <= now || endsAtMs > now + VOTELY_POLL_LIMITS.maxDurationMs) {
    throw createVotelyPollError(400, "INVALID_ENDS_AT", "endsAt must be in the future and within 365 days");
  }
  if (!Array.isArray(rawOptions) || rawOptions.length < VOTELY_POLL_LIMITS.minOptions || rawOptions.length > VOTELY_POLL_LIMITS.maxOptions) {
    throw createVotelyPollError(400, "INVALID_OPTIONS", "A poll must contain between 2 and 6 options");
  }

  const optionIds = new Set();
  const options = rawOptions.map((option) => {
    const id = typeof option?.id === "string" ? option.id.trim() : "";
    const text = typeof option?.text === "string" ? option.text.trim() : "";
    if (!id || id.length > VOTELY_POLL_LIMITS.optionId || !text || text.length > VOTELY_POLL_LIMITS.optionText) {
      throw createVotelyPollError(400, "INVALID_OPTIONS", "Each option requires a valid ID and text");
    }
    if (optionIds.has(id)) {
      throw createVotelyPollError(400, "DUPLICATE_OPTION_ID", "Option IDs must be unique");
    }
    optionIds.add(id);
    return { id, text };
  });

  const normalized = {
    title,
    description,
    options,
    boostAmount: boostAmount.toString(),
    totalCost: totalCost.toString(),
    endsAt: new Date(endsAtMs).toISOString()
  };
  const requestHash = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");

  return { ...normalized, boostAmount, totalCost, idempotencyKey, requestHash };
}

function parseVotelyLedgerMetadata(metadata) {
  if (typeof metadata !== "string") return null;
  try {
    const parsed = JSON.parse(metadata);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch (_) {
    return null;
  }
}

async function loadVotelyCreatePollReplay(conn, user, ledgerKey, requestHash) {
  const [ledgerRows] = await conn.query(
    `SELECT user_id, amount, balance_after AS balanceAfter, transaction_type AS transactionType,
            reference_id AS referenceId, metadata
       FROM votely_vt_ledger
      WHERE idempotency_key = ?
      LIMIT 1
      FOR UPDATE`,
    [ledgerKey]
  );
  if (!ledgerRows.length) return null;

  const ledger = ledgerRows[0];
  const metadata = parseVotelyLedgerMetadata(ledger.metadata);
  if (
    Number(ledger.user_id) !== Number(user.id) ||
    ledger.transactionType !== "poll_creation" ||
    !metadata ||
    Number(ledger.amount) !== -Number(metadata.totalCost) ||
    metadata.requestHash !== requestHash
  ) {
    throw createVotelyPollError(409, "IDEMPOTENCY_CONFLICT", "Idempotency-Key was already used with a different request");
  }

  const [pollRows] = await conn.query(
    `SELECT id, title, description, options, status, boost_amount AS boostAmount,
            ends_at AS endsAt, created_at AS createdAt, updated_at AS updatedAt
       FROM votely_polls
      WHERE id = ? AND user_id = ?
      LIMIT 1`,
    [ledger.referenceId, user.id]
  );
  if (!pollRows.length) {
    throw createVotelyPollError(409, "IDEMPOTENCY_INCONSISTENT", "The prior poll creation record is incomplete");
  }

  return { poll: pollRows[0], balanceAfter: String(ledger.balanceAfter), totalCost: String(metadata.totalCost) };
}

app.post(
  "/register-backend/api/votely/polls",
  verifyVotelyServiceRequest,
  limitVotelyRequests(10, 60 * 1000, (req) => `create-poll:${req.votelyUserUid}`),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const { accessToken } = req.body || {};
    let conn;

    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);
      const payload = normalizeVotelyCreatePollPayload(req.body || {});
      const ledgerKey = `poll:create:${user.id}:${payload.idempotencyKey}`;

      conn = await votelyDb.getConnection();
      await conn.query("SET time_zone = '+00:00'");
      await conn.beginTransaction();

      const [accountRows] = await conn.query(
        `SELECT balance FROM votely_vt_accounts WHERE user_id = ? FOR UPDATE`,
        [user.id]
      );
      if (!accountRows.length) {
        throw createVotelyPollError(409, "VT_ACCOUNT_NOT_FOUND", "Votely VT account is unavailable");
      }

      const replay = await loadVotelyCreatePollReplay(conn, user, ledgerKey, payload.requestHash);
      if (replay) {
        await conn.commit();
        return res.json({
          success: true,
          created: false,
          idempotentReplay: true,
          data: {
            poll: replay.poll,
            vt: { debited: Number(replay.totalCost), balanceAfter: replay.balanceAfter }
          }
        });
      }

      const currentBalance = BigInt(accountRows[0].balance);
      if (currentBalance < payload.totalCost) {
        throw createVotelyPollError(409, "INSUFFICIENT_VT", "Creating a poll costs 1 VT plus the optional Boost amount");
      }
      const newBalance = currentBalance - payload.totalCost;
			const mysqlEndsAt = new Date(payload.endsAt)
			  .toISOString()
			  .slice(0, 19)
			  .replace("T", " ");
      const [insertPoll] = await conn.query(
			  `INSERT INTO votely_polls
			    (user_id, title, description, options, status, boost_amount, ends_at)
			   VALUES (?, ?, ?, ?, 'active', ?, ?)`,
			  [
			    user.id,
			    payload.title,
			    payload.description,
			    JSON.stringify(payload.options),
			    payload.boostAmount.toString(),
			    mysqlEndsAt
			  ]
			);
      const pollId = String(insertPoll.insertId);

      await conn.query(
        `UPDATE votely_vt_accounts SET balance = ? WHERE user_id = ?`,
        [newBalance.toString(), user.id]
      );

      await conn.query(
        `INSERT INTO votely_vt_ledger
          (user_id, amount, balance_after, transaction_type, reference_id,
           idempotency_key, description, metadata)
         VALUES (?, ?, ?, 'poll_creation', ?, ?, ?, ?)`,
        [
          user.id,
          -Number(payload.totalCost),
          newBalance.toString(),
          pollId,
          ledgerKey,
          "Created a poll",
          JSON.stringify({
            action: "poll_creation",
            pollId,
            requestHash: payload.requestHash,
            idempotencyKey: payload.idempotencyKey,
            boostAmount: payload.boostAmount.toString(),
            totalCost: payload.totalCost.toString(),
            endsAt: payload.endsAt
          })
        ]
      );

      const [pollRows] = await conn.query(
        `SELECT id, title, description, options, status, boost_amount AS boostAmount,
                ends_at AS endsAt, created_at AS createdAt, updated_at AS updatedAt
           FROM votely_polls
          WHERE id = ? AND user_id = ?
          LIMIT 1`,
        [pollId, user.id]
      );

      await conn.commit();
      return res.status(201).json({
        success: true,
        created: true,
        data: {
          poll: pollRows[0],
          vt: { debited: Number(payload.totalCost), balanceAfter: newBalance.toString() }
        }
      });
    } catch (error) {
      if (conn) {
        try { await conn.rollback(); } catch (_) {}
      }
      if (error?.code && error?.statusCode) {
        return res.status(error.statusCode).json({
          success: false,
          error: error.code,
          message: error.message
        });
      }
      return sendVotelyApiError(res, error, "Unable to create the poll");
    } finally {
      if (conn) conn.release();
    }
  }
);

// -----------------------------------------------------
// VOTELY - COMMUNITY POLL BOOST (ATOMIC VT DEBIT)
// Any authenticated user may boost any active poll.
// POST /register-backend/api/votely/polls/boost
// -----------------------------------------------------
app.post(
  "/register-backend/api/votely/polls/boost",
  verifyVotelyServiceRequest,
  limitVotelyRequests(20, 60 * 1000, (req) => `poll-boost:${req.votelyUserUid || "unknown"}`),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const { accessToken, pollId, amount, idempotencyKey } = req.body || {};
    if (
      !uid || typeof pollId !== "string" || !/^\d{1,20}$/.test(pollId) ||
      !Number.isSafeInteger(amount) || amount < 1 ||
      typeof idempotencyKey !== "string" || !VOTELY_UUID_V4_RE.test(idempotencyKey)
    ) {
      return res.status(400).json({ success: false, error: "INVALID_BOOST_REQUEST", message: "Boost amount must be a positive whole number." });
    }
    let conn;
    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);
      conn = await votelyDb.getConnection();
      await conn.query("SET time_zone = '+00:00'");
      await conn.beginTransaction();

      const ledgerKey = `poll:boost:${user.id}:${idempotencyKey}`;
      const [prior] = await conn.query(
        `SELECT amount, balance_after AS balanceAfter, reference_id AS referenceId, metadata
           FROM votely_vt_ledger WHERE idempotency_key = ? LIMIT 1 FOR UPDATE`,
        [ledgerKey]
      );
      if (prior.length) {
        let metadata = {};
        try { metadata = JSON.parse(prior[0].metadata || "{}"); } catch (_) {}
        if (Number(prior[0].amount) !== -amount || String(prior[0].referenceId) !== pollId || Number(metadata.amount) !== amount) {
          throw createVotelyPollError(409, "IDEMPOTENCY_CONFLICT", "This Boost request key has already been used.");
        }
        const [pollRows] = await conn.query(
          `SELECT id, boost_amount AS boostAmount FROM votely_polls WHERE id = ? LIMIT 1`, [pollId]
        );
        if (!pollRows.length) throw createVotelyPollError(404, "POLL_NOT_FOUND", "Poll not found.");
        await conn.commit();
        return res.json({ success: true, alreadyProcessed: true, poll: { id: pollId, boostAmount: String(pollRows[0].boostAmount) }, vt: { debited: amount, balanceAfter: String(prior[0].balanceAfter) } });
      }

      const [pollRows] = await conn.query(
        `SELECT id, status, ends_at AS endsAt, boost_amount AS boostAmount
           FROM votely_polls WHERE id = ? LIMIT 1 FOR UPDATE`, [pollId]
      );
      if (!pollRows.length || pollRows[0].status !== "active" || new Date(pollRows[0].endsAt).getTime() <= Date.now()) {
        throw createVotelyPollError(404, "POLL_NOT_AVAILABLE", "Only active polls can be boosted.");
      }
      const [accountRows] = await conn.query(
        `SELECT balance FROM votely_vt_accounts WHERE user_id = ? LIMIT 1 FOR UPDATE`, [user.id]
      );
      if (!accountRows.length) throw createVotelyPollError(409, "VT_ACCOUNT_NOT_FOUND", "Votely VT account is unavailable.");
      const currentBalance = BigInt(accountRows[0].balance);
      const debit = BigInt(amount);
      if (currentBalance < debit) throw createVotelyPollError(409, "INSUFFICIENT_VT", "Not enough VT to boost this poll.");
      const newBalance = currentBalance - debit;

      await conn.query(`UPDATE votely_vt_accounts SET balance = ? WHERE user_id = ?`, [newBalance.toString(), user.id]);
      await conn.query(`UPDATE votely_polls SET boost_amount = boost_amount + ? WHERE id = ?`, [amount, pollId]);
      await conn.query(
        `INSERT INTO votely_vt_ledger
          (user_id, amount, balance_after, transaction_type, reference_id, idempotency_key, description, metadata)
         VALUES (?, ?, ?, 'poll_boost', ?, ?, ?, ?)`,
        [user.id, -amount, newBalance.toString(), pollId, ledgerKey, `Boosted poll #${pollId}`, JSON.stringify({ action: "poll_boost", pollId, amount, idempotencyKey })]
      );
      const [updatedPoll] = await conn.query(
        `SELECT id, boost_amount AS boostAmount FROM votely_polls WHERE id = ? LIMIT 1`, [pollId]
      );
      await conn.commit();
      return res.json({ success: true, poll: { id: pollId, boostAmount: String(updatedPoll[0].boostAmount) }, vt: { debited: amount, balanceAfter: newBalance.toString() } });
    } catch (error) {
      if (conn) { try { await conn.rollback(); } catch (_) {} }
      if (error?.code && error?.statusCode) {
        return res.status(error.statusCode).json({ success: false, error: error.code, message: error.message });
      }
      return sendVotelyApiError(res, error, "Unable to boost the poll");
    } finally {
      if (conn) conn.release();
    }
  }
);

app.post(
  "/register-backend/api/votely/comments/create",
  verifyVotelyServiceRequest,
  limitVotelyRequests(10, 60 * 1000, (req) => `comments-create:${req.votelyUserUid || "unknown"}`),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const accessToken =
      typeof req.body?.accessToken === "string" ? req.body.accessToken : "";
    const pollId = String(req.body?.pollId || "");
    const content =
      typeof req.body?.content === "string" ? req.body.content.trim() : "";
    const parentId =
      req.body?.parentId == null ? null : String(req.body.parentId);

    if (
      !uid ||
      !accessToken ||
      accessToken.length > 4096 ||
      !/^\d{1,20}$/.test(pollId) ||
      !content ||
      content.length > 280 ||
      (parentId !== null && !/^\d{1,20}$/.test(parentId))
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid comment or Pi session"
      });
    }

    try {
      // Verify access token directly with Pi Platform and match the signed UID.
      await verifyVotelyPiAccessToken(accessToken, uid);

      // Never trust user_id / username supplied by the browser.
      const user = await getActiveVotelyUser(uid);

      const [polls] = await votelyDb.query(
        `SELECT id
         FROM votely_polls
         WHERE id = ? AND status IN ('active', 'closed')
         LIMIT 1`,
        [pollId]
      );

      if (!polls.length) {
        return res.status(404).json({
          success: false,
          error: "Poll not found or unavailable"
        });
      }

      if (parentId !== null) {
        const [parents] = await votelyDb.query(
          `SELECT id
           FROM votely_comments
           WHERE id = ?
             AND poll_id = ?
             AND status = 'active'
             AND parent_id IS NULL
           LIMIT 1`,
          [parentId, pollId]
        );

        if (!parents.length) {
          return res.status(400).json({
            success: false,
            error: "Reply target is invalid"
          });
        }
      }

      const [result] = await votelyDb.query(
        `INSERT INTO votely_comments
           (poll_id, user_id, parent_id, content, status)
         VALUES (?, ?, ?, ?, 'active')`,
        [pollId, user.id, parentId, content]
      );

      const [created] = await votelyDb.query(
        `SELECT id, poll_id, parent_id, content, status, created_at
         FROM votely_comments
         WHERE id = ?
         LIMIT 1`,
        [result.insertId]
      );

      const row = created[0];

      return res.status(201).json({
        success: true,
        comment: {
          id: String(row.id),
          pollId: String(row.poll_id),
          parentId: row.parent_id == null ? null : String(row.parent_id),
          authorName: user.username,
          text: row.content,
          status: row.status,
          isMine: true,
          createdAt: new Date(row.created_at).getTime()
        }
      });
    } catch (error) {
      return sendVotelyApiError(res, error, "Unable to create comment");
    }
  }
);

app.post(
  "/register-backend/api/votely/comments/list",
  verifyVotelyServiceRequest,
  limitVotelyRequests(60, 60 * 1000, (req) => `comments-list:${req.body?.pollId || "unknown"}`),
  async (req, res) => {
    const pollId = String(req.body?.pollId || "");

    if (!/^\d{1,20}$/.test(pollId)) {
      return res.status(400).json({ success: false, error: "Invalid poll ID" });
    }

    try {
      const [polls] = await votelyDb.query(
        `SELECT id
         FROM votely_polls
         WHERE id = ? AND status IN ('active', 'closed')
         LIMIT 1`,
        [pollId]
      );

      if (!polls.length) {
        return res.status(404).json({ success: false, error: "Poll not found" });
      }

      const [rows] = await votelyDb.query(
        `SELECT
           c.id,
           c.poll_id,
           c.parent_id,
           c.content,
           c.status,
           c.created_at,
           u.uid AS author_uid,
           u.username AS author_name
         FROM votely_comments c
         INNER JOIN votely_users u ON u.id = c.user_id
         WHERE c.poll_id = ?
         ORDER BY c.created_at ASC, c.id ASC
         LIMIT 1000`,
        [pollId]
      );

      const comments = rows.map((row) => ({
        id: String(row.id),
        pollId: String(row.poll_id),
        parentId: row.parent_id == null ? null : String(row.parent_id),
        authorName: row.status === "active" ? row.author_name : "Votely user",
        text:
          row.status === "active"
            ? row.content
            : row.status === "deleted"
              ? "This comment was deleted."
              : "This comment is unavailable.",
        status: row.status,
        isMine: Boolean(
          req.votelyUserUid && req.votelyUserUid === row.author_uid
        ),
        createdAt: new Date(row.created_at).getTime()
      }));

      return res.json({
        success: true,
        comments,
        total: comments.length
      });
    } catch (error) {
      return sendVotelyApiError(res, error, "Unable to load comments");
    }
  }
);

app.post(
  "/register-backend/api/votely/comments/delete",
  verifyVotelyServiceRequest,
  limitVotelyRequests(10, 60 * 1000, (req) => `comments-delete:${req.votelyUserUid || "unknown"}`),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const accessToken =
      typeof req.body?.accessToken === "string" ? req.body.accessToken : "";
    const commentId = String(req.body?.commentId || "");

    if (
      !uid ||
      !accessToken ||
      accessToken.length > 4096 ||
      !/^\d{1,20}$/.test(commentId)
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid request or Pi session"
      });
    }

    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);

      const [result] = await votelyDb.query(
        `UPDATE votely_comments
         SET status = 'deleted'
         WHERE id = ?
           AND user_id = ?
           AND status = 'active'`,
        [commentId, user.id]
      );

      if (!result.affectedRows) {
        return res.status(404).json({
          success: false,
          error: "Comment not found or you cannot delete it"
        });
      }

      return res.json({
        success: true,
        commentId
      });
    } catch (error) {
      return sendVotelyApiError(res, error, "Unable to delete comment");
    }
  }
);

// =====================================================
// VOTELY - DATABASE POLL LIST
// Public Poll feed; results are returned only to users who voted.
// POST /register-backend/api/votely/polls/list
// =====================================================
app.post(
  "/register-backend/api/votely/polls/list",
  verifyVotelyServiceRequest,
  limitVotelyRequests(60, 60 * 1000, (req) => `poll-list:${req.votelyUserUid || "public"}`),
  async (req, res) => {
    const uid = req.votelyUserUid || "";
    const accessToken = typeof req.body?.accessToken === "string" ? req.body.accessToken : "";
    let viewer = null;
    try {
      if (accessToken) {
        if (!uid) return res.status(401).json({ success: false, error: "Pi session UID is required" });
        await verifyVotelyPiAccessToken(accessToken, uid);
        viewer = await getActiveVotelyUser(uid);
      }

      const limit = Math.min(100, Math.max(1, Number.parseInt(req.body?.limit, 10) || 50));
      const offset = Math.max(0, Number.parseInt(req.body?.offset, 10) || 0);
      const [pollRows] = await votelyDb.query(
        `SELECT p.id, p.user_id, p.title, p.description, p.options, p.status,
                p.boost_amount AS boostAmount, p.ends_at AS endsAt, p.created_at AS createdAt,
                u.uid AS authorUid, u.username AS authorName,
                (SELECT COUNT(*) FROM votely_comments c
                  WHERE c.poll_id = p.id AND c.status = 'active') AS commentCount
           FROM votely_polls p
           INNER JOIN votely_users u ON u.id = p.user_id
          WHERE p.status IN ('active', 'closed')
          ORDER BY p.created_at DESC, p.id DESC
          LIMIT ? OFFSET ?`,
        [limit, offset]
      );

      const pollIds = pollRows.map((row) => String(row.id));
      let voteRows = [];
      let myVoteRows = [];
      if (pollIds.length) {
        const placeholders = pollIds.map(() => "?").join(",");
        // Aggregate counts are public so every visitor can see the total votes.
        // Individual option counts are still withheld in the response until the viewer has voted.
        [voteRows] = await votelyDb.query(
          `SELECT poll_id, option_id, COUNT(*) AS voteCount
             FROM votely_votes WHERE poll_id IN (${placeholders})
            GROUP BY poll_id, option_id`, pollIds
        );
        if (viewer) {
          [myVoteRows] = await votelyDb.query(
            `SELECT poll_id, option_id FROM votely_votes
              WHERE user_id = ? AND poll_id IN (${placeholders})`,
            [viewer.id, ...pollIds]
          );
        }
      }
      const countsByPoll = new Map();
      for (const row of voteRows) {
        const key = String(row.poll_id);
        if (!countsByPoll.has(key)) countsByPoll.set(key, new Map());
        countsByPoll.get(key).set(String(row.option_id), Number(row.voteCount));
      }
      const myVotes = new Map(myVoteRows.map((row) => [String(row.poll_id), String(row.option_id)]));

      const polls = pollRows.map((row) => {
        let options = row.options;
        if (typeof options === "string") {
          try { options = JSON.parse(options); } catch (_) { options = []; }
        }
        if (!Array.isArray(options)) options = [];
        const pollId = String(row.id);
        const myVote = myVotes.get(pollId) || null;
        // Once a poll has ended, its final option-level results become public.
        // While a poll is active, only authenticated users who voted can see them.
        const hasEnded = new Date(row.endsAt).getTime() <= Date.now();
        const canSeeResults = Boolean(hasEnded || (viewer && myVote));
        const counts = countsByPoll.get(pollId) || new Map();
        const normalizedOptions = options.map((option) => ({
          id: String(option.id),
          text: String(option.text),
          // Do not disclose result counts until the viewer has voted.
          votes: canSeeResults ? (counts.get(String(option.id)) || 0) : 0
        }));
        return {
          id: pollId,
          title: row.title,
          description: row.description,
          options: normalizedOptions,
          status: row.status,
          authorUid: row.authorUid,
          authorName: row.authorName,
          createdAt: row.createdAt,
          endsAt: row.endsAt,
          boost: Number(row.boostAmount || 0),
          commentCount: Number(row.commentCount || 0),
          myVote,
          resultsVisible: canSeeResults,
          // Only the aggregate is public; option-level vote counts remain private until voting.
          totalVotes: [...counts.values()].reduce((sum, count) => sum + count, 0)
        };
      });
      return res.json({ success: true, polls, viewer: viewer ? { uid: viewer.uid, username: viewer.username } : null, pagination: { limit, offset } });
    } catch (error) {
      return sendVotelyApiError(res, error, "Unable to load polls");
    }
  }
);

// =====================================================
// VOTELY - DATABASE VOTE
// One vote per user per Poll; updates are allowed while Poll is open.
// POST /register-backend/api/votely/votes
// =====================================================
app.post(
  "/register-backend/api/votely/votes",
  verifyVotelyServiceRequest,
  limitVotelyRequests(20, 60 * 1000, (req) => `vote:${req.votelyUserUid || "unknown"}`),
  async (req, res) => {
    const uid = req.votelyUserUid || "";
    const accessToken = typeof req.body?.accessToken === "string" ? req.body.accessToken : "";
    const pollId = String(req.body?.pollId || "");
    const optionId = typeof req.body?.optionId === "string" ? req.body.optionId.trim() : "";
    if (!uid || !accessToken || !/^\d{1,20}$/.test(pollId) || !optionId || optionId.length > 100) {
      return res.status(400).json({ success: false, error: "Invalid vote request or Pi session" });
    }

    let conn;
    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);
      conn = await votelyDb.getConnection();
      await conn.query("SET time_zone = '+00:00'");
      await conn.beginTransaction();

      // Serialize concurrent first votes on the same Poll.
      const [pollRows] = await conn.query(
        `SELECT id, options, status, ends_at AS endsAt
           FROM votely_polls WHERE id = ? LIMIT 1 FOR UPDATE`, [pollId]
      );
      if (!pollRows.length || !["active", "closed"].includes(pollRows[0].status)) {
        throw createVotelyPollError(404, "POLL_NOT_FOUND", "Poll not found or unavailable");
      }
      const poll = pollRows[0];
      const endsAt = new Date(poll.endsAt).getTime();
      if (poll.status !== "active" || !Number.isFinite(endsAt) || endsAt <= Date.now()) {
        throw createVotelyPollError(409, "POLL_CLOSED", "This poll is closed. Voting is no longer available.");
      }

      let options = poll.options;
      if (typeof options === "string") {
        try { options = JSON.parse(options); } catch (_) { options = []; }
      }
      if (!Array.isArray(options) || !options.some((option) => String(option.id) === optionId)) {
        throw createVotelyPollError(400, "INVALID_OPTION", "The selected option does not belong to this poll.");
      }

      const [existingVotes] = await conn.query(
        `SELECT id, option_id AS optionId
           FROM votely_votes WHERE poll_id = ? AND user_id = ? LIMIT 1 FOR UPDATE`,
        [pollId, user.id]
      );
      const isFirstVote = existingVotes.length === 0;
      let balanceAfter = null;

      if (isFirstVote) {
        const [accountRows] = await conn.query(
          `SELECT balance FROM votely_vt_accounts WHERE user_id = ? LIMIT 1 FOR UPDATE`,
          [user.id]
        );
        if (!accountRows.length) {
          throw createVotelyPollError(409, "VT_ACCOUNT_NOT_FOUND", "Votely VT account is unavailable");
        }
        const currentBalance = BigInt(accountRows[0].balance);
        if (currentBalance < 1n) {
          throw createVotelyPollError(409, "INSUFFICIENT_VT", "1 VT is required to cast your first vote");
        }
        balanceAfter = (currentBalance - 1n).toString();

        await conn.query(
          `UPDATE votely_vt_accounts SET balance = ? WHERE user_id = ?`,
          [balanceAfter, user.id]
        );
        await conn.query(
          `INSERT INTO votely_vt_ledger
            (user_id, amount, balance_after, transaction_type, reference_id,
             idempotency_key, description, metadata)
           VALUES (?, -1, ?, 'vote', ?, ?, ?, ?)`,
          [
            user.id,
            balanceAfter,
            pollId,
            `vote:${user.id}:${pollId}`,
            "First vote on a poll",
            JSON.stringify({ action: "first_vote", pollId, optionId })
          ]
        );
        await conn.query(
          `INSERT INTO votely_votes (poll_id, user_id, option_id)
           VALUES (?, ?, ?)`,
          [pollId, user.id, optionId]
        );
      } else {
        await conn.query(
          `UPDATE votely_votes
              SET option_id = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
          [optionId, existingVotes[0].id]
        );
        const [accountRows] = await conn.query(
          `SELECT balance FROM votely_vt_accounts WHERE user_id = ? LIMIT 1`,
          [user.id]
        );
        balanceAfter = accountRows.length ? String(accountRows[0].balance) : null;
      }

      const [countRows] = await conn.query(
        `SELECT option_id, COUNT(*) AS voteCount
           FROM votely_votes WHERE poll_id = ? GROUP BY option_id`, [pollId]
      );
      const counts = new Map(countRows.map((row) => [String(row.option_id), Number(row.voteCount)]));
      const resultOptions = options.map((option) => ({
        id: String(option.id), text: String(option.text), votes: counts.get(String(option.id)) || 0
      }));

      await conn.commit();
      return res.json({
        success: true,
        pollId,
        myVote: optionId,
        firstVote: isFirstVote,
        voteChanged: !isFirstVote,
        options: resultOptions,
        totalVotes: resultOptions.reduce((sum, option) => sum + option.votes, 0),
        resultsVisible: true,
        vt: { debited: isFirstVote ? 1 : 0, balanceAfter }
      });
    } catch (error) {
      if (conn) { try { await conn.rollback(); } catch (_) {} }
      if (error?.code && error?.statusCode) {
        return res.status(error.statusCode).json({
          success: false,
          error: error.code,
          message: error.message
        });
      }
      return sendVotelyApiError(res, error, "Unable to save vote");
    } finally {
      if (conn) conn.release();
    }
  }
);


/* =====================================================
   VOTELY - PI MAINNET PAYMENT TEST (0.1 PI)
   Không cộng VT, không ghi database, không cập nhật ví.
===================================================== */



// -----------------------------------------------------
// VOTELY - VALIDATE PI MAINNET TEST PAYMENT
// -----------------------------------------------------

const VOTELY_PI_TEST_AMOUNT = 0.1;

function isValidVotelyPiTestPayment(payment, paymentId, uid) {
  const metadata =
    payment?.metadata && typeof payment.metadata === "object"
      ? payment.metadata
      : {};

  return Boolean(
    payment &&
    payment.identifier === paymentId &&
    String(payment.user_uid) === String(uid) &&
    Number(payment.amount) === VOTELY_PI_TEST_AMOUNT &&
    metadata.app === "votely" &&
    metadata.purpose === "pi_payment_test" &&
    String(metadata.buyerUid) === String(uid) &&
    !payment.status?.cancelled &&
    !payment.status?.user_cancelled
  );
}


app.post(
  "/register-backend/api/votely/pi-test/approve",
  verifyVotelyServiceRequest,
  limitVotelyRequests(
    10,
    60 * 1000,
    (req) => `pi-test-approve:${req.votelyUserUid}`
  ),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const { accessToken, paymentId } = req.body || {};

    if (
      !uid ||
      typeof paymentId !== "string" ||
      !paymentId.trim() ||
      paymentId.length > 191
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid Pi test payment request"
      });
    }

    try {
      // 1. Xác minh Pi Access Token
      await verifyVotelyPiAccessToken(accessToken, uid);

      // 2. Kiểm tra tài khoản Votely
      await getActiveVotelyUser(uid);

      // 3. Lấy giao dịch từ Pi Platform
      const payment = await votelyPiRequest(
        `/payments/${encodeURIComponent(paymentId)}`
      );

      // 4. Kiểm tra thông tin giao dịch
      if (
        !isValidVotelyPiTestPayment(
          payment,
          paymentId,
          uid
        )
      ) {
        return res.status(400).json({
          success: false,
          error: "Payment is not a valid 0.1 Pi Votely test payment"
        });
      }

      // 5. Không approve giao dịch đã hoàn tất
      if (payment.status?.developer_completed) {
        return res.status(409).json({
          success: false,
          error: "Payment has already been completed"
        });
      }

      // 6. Đã approve thì trả về thành công
      if (payment.status?.developer_approved) {
        return res.json({
          success: true,
          approved: true,
          alreadyApproved: true
        });
      }

      // 7. Gửi yêu cầu approve đến Pi
      await votelyPiRequest(
        `/payments/${encodeURIComponent(paymentId)}/approve`,
        {
          method: "POST",
          body: JSON.stringify({})
        }
      );

      return res.json({
        success: true,
        approved: true
      });

    } catch (error) {
      return sendVotelyApiError(
        res,
        error,
        "Unable to approve the test Pi payment"
      );
    }
  }
);


app.post(
  "/register-backend/api/votely/pi-test/complete",
  verifyVotelyServiceRequest,
  limitVotelyRequests(
    10,
    60 * 1000,
    (req) => `pi-test-complete:${req.votelyUserUid}`
  ),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const { accessToken, paymentId, txid } = req.body || {};

    if (
      !uid ||
      typeof paymentId !== "string" ||
      !paymentId.trim() ||
      paymentId.length > 191 ||
      typeof txid !== "string" ||
      !txid.trim() ||
      txid.length > 191
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid Pi test completion request"
      });
    }

    try {
      // 1. Xác minh Pi Access Token
      await verifyVotelyPiAccessToken(accessToken, uid);

      // 2. Kiểm tra tài khoản Votely
      await getActiveVotelyUser(uid);

      // 3. Lấy giao dịch từ Pi
      const payment = await votelyPiRequest(
        `/payments/${encodeURIComponent(paymentId)}`
      );

      // 4. Kiểm tra giao dịch
      if (
        !isValidVotelyPiTestPayment(
          payment,
          paymentId,
          uid
        )
      ) {
        return res.status(400).json({
          success: false,
          error: "Payment is not a valid 0.1 Pi Votely test payment"
        });
      }

      // 5. Kiểm tra Transaction ID
      if (
        payment.transaction?.txid &&
        payment.transaction.txid !== txid
      ) {
        return res.status(400).json({
          success: false,
          error: "Transaction ID does not match the Pi payment"
        });
      }

      // 6. Xử lý trường hợp đã complete trước đó
      if (payment.status?.developer_completed) {
        if (
          (
            payment.transaction?.verified === true ||
            payment.status?.transaction_verified === true
          ) &&
          payment.transaction?.txid === txid
        ) {
          return res.json({
            success: true,
            completed: true,
            alreadyCompleted: true,
            paymentId,
            txid,
            amount: VOTELY_PI_TEST_AMOUNT,
            vtCredited: false
          });
        }

        return res.status(409).json({
          success: false,
          error: "Payment is completed but the transaction could not be verified"
        });
      }

      // 7. Phải approve trước khi complete
      if (!payment.status?.developer_approved) {
        return res.status(409).json({
          success: false,
          error: "Payment has not been approved yet"
        });
      }

      // 8. Gửi yêu cầu complete đến Pi
      await votelyPiRequest(
        `/payments/${encodeURIComponent(paymentId)}/complete`,
        {
          method: "POST",
          body: JSON.stringify({ txid })
        }
      );

      // 9. Đọc lại trạng thái từ Pi
      const confirmed = await votelyPiRequest(
        `/payments/${encodeURIComponent(paymentId)}`
      );

      // 10. Xác minh kết quả cuối cùng
      if (
        !isValidVotelyPiTestPayment(
          confirmed,
          paymentId,
          uid
        ) ||
        confirmed.status?.developer_completed !== true ||
        !(
          confirmed.transaction?.verified === true ||
          confirmed.status?.transaction_verified === true
        ) ||
        confirmed.transaction?.txid !== txid
      ) {
        return res.status(409).json({
          success: false,
          error: "Pi has not confirmed this payment as completed"
        });
      }

      // 11. Trả kết quả
      // Không ghi database, không cộng VT.
      return res.json({
        success: true,
        completed: true,
        paymentId,
        txid,
        amount: VOTELY_PI_TEST_AMOUNT,
        vtCredited: false
      });

    } catch (error) {
      return sendVotelyApiError(
        res,
        error,
        "Unable to complete the test Pi payment"
      );
    }
  }
);


// END VOTELY PI MAINNET PAYMENT TEST

// =====================================================
// END VOTELY PI VT PURCHASES + REWARDED AD VERIFICATION
// =====================================================

// Route test server
app.get("/register-backend", (req, res) => {
  res.json({ status: "Backend register đang hoạt động." });
});

app.listen(3000, () => {
  console.log("Server đang chạy tại http://localhost:3000");
});
