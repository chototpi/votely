const { createHash, createHmac, timingSafeEqual, randomUUID } = require("crypto");
const fs = require("fs");
const path = require("path");

module.exports = function registerVotelyRoutes(app, { db, StellarSdk, votelyDb, limitVotelyRequests }) {
  const VOTELY_API_KEY = process.env.VOTELY_API_KEY;
  const VOTELY_SERVICE_SECRET = process.env.VOTELY_SERVICE_SECRET;
  const VOTELY_SIGNATURE_MAX_AGE_MS = 5 * 60 * 1000;
  const VOTELY_PI_API_BASE = "https://api.minepi.com/v2";
  const VOTELY_VT_PACKAGES = Object.freeze({
    "vt-100": { amountPi: 1, vtAmount: 100 },
    "vt-500": { amountPi: 5, vtAmount: 500 },
    "vt-1000": { amountPi: 10, vtAmount: 1000 }
  });

function getVotelyEndpoint(req) {
  return req.originalUrl.replace(/^\/server/, "");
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

app.post(
  "/server/api/votely/sync-user",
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
  "/server/api/votely/vt/balance",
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
  "/server/api/votely/vt/history",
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

// Mobile World routes are registered from ./mw.js

app.post(
  "/server/api/votely/vt/purchase/approve",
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
// POST /server/api/votely/vt/purchase/complete
// -----------------------------------------------------

app.post(
  "/server/api/votely/vt/purchase/complete",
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
// POST /server/api/votely/vt/reward-ad
// Body: { accessToken, adId }
// -----------------------------------------------------

app.post(
  "/server/api/votely/vt/reward-ad",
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
// POST /server/api/votely/vt/reward-ad/status
// Body: { accessToken }
// -----------------------------------------------------

app.post(
  "/server/api/votely/vt/reward-ad/status",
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
// POST /server/api/votely/vt/wallet
// Returns authoritative balance, recent ledger, and UTC daily ad usage.
// -----------------------------------------------------

app.post(
  "/server/api/votely/vt/wallet",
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
// POST /server/api/votely/polls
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

const VOTELY_CATEGORY_SLUGS = Object.freeze({
  "Pi Network": "pi-network", Technology: "technology", Business: "business",
  Economy: "economy", Finance: "finance", Politics: "politics", Society: "society",
  Lifestyle: "lifestyle", Food: "food", Gaming: "gaming",
  Entertainment: "entertainment", Sports: "sports", Education: "education", Other: "other"
});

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
  if (!Number.isSafeInteger(boostAmountNumber) || boostAmountNumber < 0 || boostAmountNumber > Number.MAX_SAFE_INTEGER - 1) {
    throw createVotelyPollError(400, "INVALID_BOOST_AMOUNT", "boostAmount must be a non-negative whole number within the supported numeric range");
  }
  const boostAmount = BigInt(boostAmountNumber);
  const totalCost = 1n + boostAmount;
  const rawEndsAt = typeof body?.endsAt === "string" ? body.endsAt.trim() : "";
  const categoryName = typeof body?.category === "string" ? body.category.trim() : "";
  const categorySlug = VOTELY_CATEGORY_SLUGS[categoryName];
  const coverImage = typeof body?.coverImage === "string" ? body.coverImage.trim() : "";
  const youtubeUrlRaw = typeof body?.youtubeUrl === "string" ? body.youtubeUrl.trim() : "";
  let youtubeVideoId = null;
  if (youtubeUrlRaw) {
    try {
      const parsed = new URL(youtubeUrlRaw);
      if (parsed.hostname === "youtu.be") youtubeVideoId = parsed.pathname.slice(1);
      else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(parsed.hostname)) {
        if (parsed.pathname === "/watch") youtubeVideoId = parsed.searchParams.get("v");
        else if (parsed.pathname.startsWith("/embed/") || parsed.pathname.startsWith("/shorts/")) youtubeVideoId = parsed.pathname.split("/")[2];
      }
    } catch (_) {}
    if (!youtubeVideoId || !/^[A-Za-z0-9_-]{11}$/.test(youtubeVideoId)) {
      throw createVotelyPollError(400, "INVALID_YOUTUBE_URL", "Enter a valid YouTube video URL.");
    }
  }
  if (coverImage && (!/^https:\/\/[^/]+\/server\/uploads\/votely\/[0-9a-f-]{36}\.webp$/i.test(coverImage) || coverImage.length > 500)) {
    throw createVotelyPollError(400, "INVALID_COVER_IMAGE", "Invalid poll image.");
  }
  const youtubeUrl = youtubeVideoId ? `https://www.youtube-nocookie.com/embed/${youtubeVideoId}` : null;
  const rawOptions = body?.options;
  if (!categorySlug) {
    throw createVotelyPollError(400, "INVALID_CATEGORY", "Choose a valid poll category");
  }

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
    categorySlug,
    coverImage: coverImage || null,
    youtubeUrl,
    options,
    allowUserOptions: body?.allowUserOptions !== false,
    boostAmount: boostAmount.toString(),
    totalCost: totalCost.toString(),
    endsAt: new Date(endsAtMs).toISOString()
  };
  const requestHash = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");

  return { ...normalized, categoryName, categorySlug, coverImage: coverImage || null, youtubeUrl, boostAmount, totalCost, idempotencyKey, requestHash };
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
  "/server/api/votely/polls",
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
			const [categoryRows] = await conn.query(
        `SELECT id, name FROM votely_categories WHERE slug = ? AND is_active = 1 LIMIT 1`,
        [payload.categorySlug]
      );
      if (!categoryRows.length) {
        throw createVotelyPollError(400, "INVALID_CATEGORY", "This poll category is unavailable.");
      }
      const mysqlEndsAt = new Date(payload.endsAt)
			  .toISOString()
			  .slice(0, 19)
			  .replace("T", " ");
      const [insertPoll] = await conn.query(
			  `INSERT INTO votely_polls
			    (user_id, category_id, title, description, options, status, boost_amount, ends_at, cover_image, youtube_url, allow_user_options)
			   VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
			  [
			    user.id,
			    categoryRows[0].id,
			    payload.title,
			    payload.description,
			    JSON.stringify(payload.options),
			    payload.boostAmount.toString(),
			    mysqlEndsAt,
          payload.coverImage,
          payload.youtubeUrl,
          payload.allowUserOptions ? 1 : 0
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
// VOTELY - ADD POLL OPTION + CONTRIBUTION (ATOMIC VT DEBIT)
// Authenticated users may add options when the poll creator allows it; the owner may always add.
// POST /server/api/votely/polls/options/add
// -----------------------------------------------------
app.post(
  "/server/api/votely/polls/options/add",
  verifyVotelyServiceRequest,
  limitVotelyRequests(20, 60 * 1000, (req) => `poll-add-option:${req.votelyUserUid || "unknown"}`),
  async (req, res) => {
    const uid = req.votelyUserUid || "";
    const accessToken = typeof req.body?.accessToken === "string" ? req.body.accessToken : "";
    const pollId = String(req.body?.pollId || "");
    const optionText = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    const boostAmount = req.body?.boostAmount;
    const idempotencyKey = typeof req.body?.idempotencyKey === "string" ? req.body.idempotencyKey.trim() : "";

    if (
      !uid || !accessToken || accessToken.length > 4096 ||
      !/^\d{1,20}$/.test(pollId) || !optionText || optionText.length > VOTELY_POLL_LIMITS.optionText ||
      !Number.isSafeInteger(boostAmount) || boostAmount < 1 ||
      !VOTELY_UUID_V4_RE.test(idempotencyKey)
    ) {
      return res.status(400).json({ success: false, error: "INVALID_ADD_OPTION_REQUEST", message: "Enter an option of 1–60 characters." });
    }

    let conn;
    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);
      conn = await votelyDb.getConnection();
      await conn.query("SET time_zone = '+00:00'");
      await conn.beginTransaction();

      const ledgerKey = `poll:add-option:${user.id}:${idempotencyKey}`;
      const [priorRows] = await conn.query(
        `SELECT amount, balance_after AS balanceAfter, reference_id AS referenceId, metadata
           FROM votely_vt_ledger WHERE idempotency_key = ? LIMIT 1 FOR UPDATE`,
        [ledgerKey]
      );
      if (priorRows.length) {
        let metadata = {};
        try { metadata = JSON.parse(priorRows[0].metadata || "{}"); } catch (_) {}
        if (
          Number(priorRows[0].amount) !== -boostAmount || String(priorRows[0].referenceId) !== pollId ||
          String(metadata.text || "") !== optionText || Number(metadata.boostAmount) !== boostAmount
        ) {
          throw createVotelyPollError(409, "IDEMPOTENCY_CONFLICT", "This add-option request key has already been used.");
        }
        const [replayPollRows] = await conn.query(
          `SELECT boost_amount AS boostAmount FROM votely_polls WHERE id = ? LIMIT 1`,
          [pollId]
        );
        await conn.commit();
        return res.json({
          success: true,
          alreadyProcessed: true,
          pollId,
          option: { id: String(metadata.optionId), text: optionText, votes: 0 },
          poll: { id: pollId, boostAmount: String(replayPollRows[0]?.boostAmount ?? 0) },
          vt: { debited: boostAmount, balanceAfter: String(priorRows[0].balanceAfter) }
        });
      }

      const [pollRows] = await conn.query(
        `SELECT id, user_id AS userId, options, status, ends_at AS endsAt,
                allow_user_options AS allowUserOptions
           FROM votely_polls WHERE id = ? LIMIT 1 FOR UPDATE`,
        [pollId]
      );
      if (!pollRows.length || pollRows[0].status !== "active" || new Date(pollRows[0].endsAt).getTime() <= Date.now()) {
        throw createVotelyPollError(404, "POLL_NOT_AVAILABLE", "Only active polls can receive new options.");
      }

      const isPollOwner = Number(pollRows[0].userId) === Number(user.id);
      const communityOptionsAllowed = Number(pollRows[0].allowUserOptions) === 1;
      if (!communityOptionsAllowed && !isPollOwner) {
        throw createVotelyPollError(403, "OPTIONS_DISABLED", "The poll creator has disabled community suggestions.");
      }

      let options = pollRows[0].options;
      if (typeof options === "string") {
        try { options = JSON.parse(options); } catch (_) { options = []; }
      }
      if (!Array.isArray(options)) options = [];
      if (options.some((option) => String(option.text || "").trim().toLocaleLowerCase() === optionText.toLocaleLowerCase())) {
        throw createVotelyPollError(409, "DUPLICATE_OPTION", "This option already exists in the poll.");
      }

      const [accountRows] = await conn.query(
        `SELECT balance FROM votely_vt_accounts WHERE user_id = ? LIMIT 1 FOR UPDATE`,
        [user.id]
      );
      if (!accountRows.length) throw createVotelyPollError(409, "VT_ACCOUNT_NOT_FOUND", "Votely VT account is unavailable.");
      const currentBalance = BigInt(accountRows[0].balance);
      const debit = BigInt(boostAmount);
      if (currentBalance < debit) throw createVotelyPollError(409, "INSUFFICIENT_VT", "Not enough VT for this contribution.");

      const option = { id: `option-${randomUUID()}`, text: optionText };
      const updatedOptions = [...options, option];
      const balanceAfter = (currentBalance - debit).toString();

      await conn.query(
        `UPDATE votely_polls
            SET options = ?, boost_amount = boost_amount + ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
        [JSON.stringify(updatedOptions), boostAmount, pollId]
      );
      await conn.query(
        `UPDATE votely_vt_accounts SET balance = ? WHERE user_id = ?`,
        [balanceAfter, user.id]
      );
      await conn.query(
        `INSERT INTO votely_vt_ledger
          (user_id, amount, balance_after, transaction_type, reference_id, idempotency_key, description, metadata)
         VALUES (?, ?, ?, 'poll_boost', ?, ?, ?, ?)`,
        [
          user.id, -boostAmount, balanceAfter, pollId, ledgerKey,
          `Added an option to poll #${pollId} with ${boostAmount} VT Boost`,
          JSON.stringify({ action: "poll_option_add", pollId, optionId: option.id, text: optionText, boostAmount, idempotencyKey })
        ]
      );

      const [updatedPollRows] = await conn.query(
        `SELECT boost_amount AS boostAmount FROM votely_polls WHERE id = ? LIMIT 1`,
        [pollId]
      );
      await conn.commit();
      return res.status(201).json({
        success: true,
        pollId,
        option: { ...option, votes: 0 },
        poll: { id: pollId, boostAmount: String(updatedPollRows[0]?.boostAmount ?? 0) },
        vt: { debited: boostAmount, balanceAfter }
      });
    } catch (error) {
      if (conn) { try { await conn.rollback(); } catch (_) {} }
      if (error?.code && error?.statusCode) {
        return res.status(error.statusCode).json({ success: false, error: error.code, message: error.message });
      }
      return sendVotelyApiError(res, error, "Unable to add an option to the poll");
    } finally {
      if (conn) conn.release();
    }
  }
);

// -----------------------------------------------------
// VOTELY - COMMUNITY POLL BOOST (ATOMIC VT DEBIT)
// Any authenticated user may boost any active poll.
// POST /server/api/votely/polls/boost
// -----------------------------------------------------
app.post(
  "/server/api/votely/polls/boost",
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

// -----------------------------------------------------
// VOTELY - EXTEND OWN POLL DURATION (ATOMIC VT DEBIT)
// Cost: 1 VT per additional day. Expired active polls resume from now.
// POST /server/api/votely/polls/extend
// -----------------------------------------------------
app.post(
  "/server/api/votely/polls/extend",
  verifyVotelyServiceRequest,
  limitVotelyRequests(10, 60 * 1000, (req) => `poll-extend:${req.votelyUserUid || "unknown"}`),
  async (req, res) => {
    const uid = req.votelyUserUid;
    const { accessToken, pollId, days, idempotencyKey } = req.body || {};
    if (
      !uid || typeof pollId !== "string" || !/^\d{1,20}$/.test(pollId) ||
      !Number.isSafeInteger(days) || days < 1 || days > 30 ||
      typeof idempotencyKey !== "string" || !VOTELY_UUID_V4_RE.test(idempotencyKey)
    ) {
      return res.status(400).json({ success: false, error: "INVALID_EXTENSION_REQUEST", message: "Extension must be between 1 and 30 whole days." });
    }

    let conn;
    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);
      conn = await votelyDb.getConnection();
      await conn.query("SET time_zone = '+00:00'");
      await conn.beginTransaction();

      const ledgerKey = `poll:extend:${user.id}:${idempotencyKey}`;
      const [prior] = await conn.query(
        `SELECT amount, balance_after AS balanceAfter, reference_id AS referenceId, metadata
           FROM votely_vt_ledger WHERE idempotency_key = ? LIMIT 1 FOR UPDATE`,
        [ledgerKey]
      );
      if (prior.length) {
        let metadata = {};
        try { metadata = JSON.parse(prior[0].metadata || "{}"); } catch (_) {}
        if (
          Number(prior[0].amount) !== -days || String(prior[0].referenceId) !== pollId ||
          Number(metadata.days) !== days || metadata.action !== "poll_extend"
        ) {
          throw createVotelyPollError(409, "IDEMPOTENCY_CONFLICT", "This extension request key has already been used.");
        }
        const [pollRows] = await conn.query(
          `SELECT id, DATE_FORMAT(ends_at, '%Y-%m-%dT%H:%i:%s.000Z') AS endsAt FROM votely_polls WHERE id = ? AND user_id = ? LIMIT 1`,
          [pollId, user.id]
        );
        if (!pollRows.length) throw createVotelyPollError(404, "POLL_NOT_FOUND", "Poll not found.");
        await conn.commit();
        return res.json({
          success: true,
          alreadyProcessed: true,
          poll: { id: pollId, endsAt: String(pollRows[0].endsAt) },
          vt: { debited: days, balanceAfter: String(prior[0].balanceAfter) }
        });
      }

      // Lock and verify ownership before touching the wallet.
      const [pollRows] = await conn.query(
        `SELECT id, user_id AS userId, status, ends_at AS endsAt
           FROM votely_polls WHERE id = ? LIMIT 1 FOR UPDATE`,
        [pollId]
      );
      if (!pollRows.length) throw createVotelyPollError(404, "POLL_NOT_FOUND", "Poll not found.");
      const poll = pollRows[0];
      if (String(poll.userId) !== String(user.id)) {
        throw createVotelyPollError(403, "NOT_POLL_OWNER", "Only the poll creator can extend this poll.");
      }
      if (poll.status !== "active") {
        throw createVotelyPollError(409, "POLL_NOT_EXTENDABLE", "This poll cannot be extended because it is no longer active.");
      }

      const [accountRows] = await conn.query(
        `SELECT balance FROM votely_vt_accounts WHERE user_id = ? LIMIT 1 FOR UPDATE`,
        [user.id]
      );
      if (!accountRows.length) {
        throw createVotelyPollError(409, "VT_ACCOUNT_NOT_FOUND", "Votely VT account is unavailable.");
      }
      const currentBalance = BigInt(accountRows[0].balance);
      const debit = BigInt(days);
      if (currentBalance < debit) {
        throw createVotelyPollError(409, "INSUFFICIENT_VT", `Extending this poll by ${days} day${days === 1 ? "" : "s"} requires ${days} VT.`);
      }
      const newBalance = currentBalance - debit;

      await conn.query(
        `UPDATE votely_vt_accounts SET balance = ? WHERE user_id = ?`,
        [newBalance.toString(), user.id]
      );
      // Add days to the later of the current end date or now, so an expired
      // active poll can be extended without losing days to elapsed time.
      await conn.query(
        `UPDATE votely_polls
            SET ends_at = DATE_ADD(IF(ends_at > UTC_TIMESTAMP(), ends_at, UTC_TIMESTAMP()), INTERVAL ? DAY),
                updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND user_id = ?`,
        [days, pollId, user.id]
      );
      await conn.query(
        `INSERT INTO votely_vt_ledger
          (user_id, amount, balance_after, transaction_type, reference_id,
           idempotency_key, description, metadata)
         VALUES (?, ?, ?, 'poll_boost', ?, ?, ?, ?)`,
        [
          user.id,
          -days,
          newBalance.toString(),
          pollId,
          ledgerKey,
          `Extended poll #${pollId} by ${days} day${days === 1 ? "" : "s"}`,
          JSON.stringify({ action: "poll_extend", pollId, days, idempotencyKey })
        ]
      );
      const [updatedPoll] = await conn.query(
        `SELECT id, DATE_FORMAT(ends_at, '%Y-%m-%dT%H:%i:%s.000Z') AS endsAt FROM votely_polls WHERE id = ? AND user_id = ? LIMIT 1`,
        [pollId, user.id]
      );
      await conn.commit();
      return res.json({
        success: true,
        poll: { id: pollId, endsAt: String(updatedPoll[0].endsAt) },
        vt: { debited: days, balanceAfter: newBalance.toString() }
      });
    } catch (error) {
      if (conn) { try { await conn.rollback(); } catch (_) {} }
      if (error?.code && error?.statusCode) {
        return res.status(error.statusCode).json({ success: false, error: error.code, message: error.message });
      }
      return sendVotelyApiError(res, error, "Unable to extend the poll");
    } finally {
      if (conn) conn.release();
    }
  }
);

app.post(
  "/server/api/votely/comments/create",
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
  "/server/api/votely/comments/list",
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
  "/server/api/votely/comments/delete",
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
// VOTELY - POLL IMAGE UPLOAD
// Raw image request: maximum 10 MB. Server converts to WebP and
// stores only files smaller than 1 MB in uploads/votely.
// =====================================================
app.post(
  "/server/api/votely/polls/image",
  verifyVotelyServiceRequest,
  limitVotelyRequests(5, 60 * 1000, (req) => `poll-image:${req.votelyUserUid}`),
  async (req, res) => {
    try {
      const uid = req.votelyUserUid;
      const accessToken = req.get("X-Pi-Access-Token") || "";
      await verifyVotelyPiAccessToken(accessToken, uid);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 10 * 1024 * 1024) {
          return res.status(413).json({ success: false, error: "IMAGE_TOO_LARGE", message: "Image must be 10 MB or smaller." });
        }
        chunks.push(chunk);
      }
      const input = Buffer.concat(chunks);
      if (!input.length) return res.status(400).json({ success: false, error: "EMPTY_IMAGE", message: "Choose an image to upload." });

      const sharp = require("sharp");
      const metadata = await sharp(input, { limitInputPixels: 40000000 }).metadata();
      if (!["jpeg", "png", "webp"].includes(metadata.format)) {
        return res.status(400).json({ success: false, error: "INVALID_IMAGE", message: "Only JPG, PNG, and WebP images are accepted." });
      }

      let output = null;
      for (const width of [2000, 1600, 1280, 1024, 800, 640]) {
        for (const quality of [82, 72, 62, 52, 42]) {
          const candidate = await sharp(input, { limitInputPixels: 40000000 })
            .rotate()
            .resize({ width, height: width, fit: "inside", withoutEnlargement: true })
            .webp({ quality, effort: 5 })
            .toBuffer();
          if (candidate.length < 1024 * 1024) { output = candidate; break; }
        }
        if (output) break;
      }
      if (!output) {
        return res.status(422).json({ success: false, error: "IMAGE_COMPRESSION_FAILED", message: "This image cannot be compressed below 1 MB. Please choose another image." });
      }

      const uploadDir = process.env.VOTELY_UPLOAD_DIR || path.join(process.cwd(), "uploads", "votely");
      await fs.promises.mkdir(uploadDir, { recursive: true });
      const filename = `${randomUUID()}.webp`;
      await fs.promises.writeFile(path.join(uploadDir, filename), output, { flag: "wx" });
      const publicBase = (process.env.VOTELY_PUBLIC_BASE_URL || `${req.protocol}://${req.get("host")}/server`).replace(/\/$/, "");
      return res.json({ success: true, imageUrl: `${publicBase}/uploads/votely/${filename}`, sizeBytes: output.length });
    } catch (error) {
      console.error("[Votely] Poll image upload failed:", error);
      return res.status(error.statusCode || 500).json({ success: false, error: "IMAGE_UPLOAD_FAILED", message: "Unable to process this image." });
    }
  }
);

app.get("/server/uploads/votely/:filename", async (req, res) => {
  const filename = req.params.filename || "";
  if (!/^[0-9a-f-]{36}\.webp$/i.test(filename)) return res.sendStatus(404);
  const uploadDir = process.env.VOTELY_UPLOAD_DIR || path.join(process.cwd(), "uploads", "votely");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  return res.sendFile(path.join(uploadDir, filename), (error) => {
    if (error && !res.headersSent) res.sendStatus(404);
  });
});

// =====================================================
// VOTELY - DATABASE POLL LIST
// Public Poll feed; active-poll results are returned only to voters, while ended-poll results are public.
// POST /server/api/votely/polls/list
// =====================================================
app.post(
  "/server/api/votely/polls/list",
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
                p.cover_image AS coverImage, p.youtube_url AS youtubeUrl,
                p.allow_user_options AS allowUserOptions,
                cat.name AS categoryName, cat.slug AS categorySlug,
                u.uid AS authorUid, u.username AS authorName,
                (SELECT COUNT(*) FROM votely_comments c
                  WHERE c.poll_id = p.id AND c.status = 'active') AS commentCount
           FROM votely_polls p
           INNER JOIN votely_users u ON u.id = p.user_id
           LEFT JOIN votely_categories cat ON cat.id = p.category_id
          WHERE p.status IN ('active', 'closed')
          ORDER BY p.created_at DESC, p.id DESC
          LIMIT ? OFFSET ?`,
        [limit, offset]
      );

      const pollIds = pollRows.map((row) => String(row.id));
      let voteRows = [];
      let uniqueVoterRows = [];
      let myVoteRows = [];
      if (pollIds.length) {
        const placeholders = pollIds.map(() => "?").join(",");
        // Option vote totals and unique voters are separate aggregates. VT Boost is never counted as a vote.
        [voteRows] = await votelyDb.query(
          `SELECT poll_id, option_id, COUNT(*) AS voteCount
             FROM votely_votes WHERE poll_id IN (${placeholders})
            GROUP BY poll_id, option_id`, pollIds
        );
        [uniqueVoterRows] = await votelyDb.query(
          `SELECT poll_id, COUNT(DISTINCT user_id) AS uniqueVoters
             FROM votely_votes WHERE poll_id IN (${placeholders})
            GROUP BY poll_id`, pollIds
        );
        if (viewer) {
          [myVoteRows] = await votelyDb.query(
            `SELECT poll_id, option_id FROM votely_votes
              WHERE user_id = ? AND poll_id IN (${placeholders})`,
            [viewer.id, ...pollIds]
          );
        }
      }
      const uniqueVotersByPoll = new Map(uniqueVoterRows.map((row) => [String(row.poll_id), Number(row.uniqueVoters || 0)]));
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
        // Reveal option-level vote counts to everyone once a poll has ended.
        // While a poll is active, only users who voted can see its results.
        const isEnded = row.status === "closed" || new Date(row.endsAt).getTime() <= Date.now();
        const hasVoted = Boolean(viewer && myVote);
        const canSeeResults = isEnded || hasVoted;
        const counts = countsByPoll.get(pollId) || new Map();
        const normalizedOptions = options.map((option) => ({
          id: String(option.id),
          text: String(option.text),
          // Do not disclose active-poll result counts until the viewer has voted.
          votes: canSeeResults ? (counts.get(String(option.id)) || 0) : 0,
          // The exact amount is delivered for the Boost modal; the public UI only shows a Sponsored label.
          booster: Math.max(0, Number(option.booster || 0))
        }));
        return {
          id: pollId,
          title: row.title,
          description: row.description,
          options: normalizedOptions,
          status: row.status,
          authorUid: row.authorUid,
          authorName: row.authorName,
          allowUserOptions: Number(row.allowUserOptions) !== 0,
          category: row.categoryName || "Other",
          categorySlug: row.categorySlug || "other",
          createdAt: row.createdAt,
          endsAt: row.endsAt,
          coverImage: row.coverImage || null,
          youtubeUrl: row.youtubeUrl || null,
          boost: Number(row.boostAmount || 0),
          commentCount: Number(row.commentCount || 0),
          myVote,
          resultsVisible: canSeeResults,
          // Vote totals and unique voters are derived only from votely_votes, never from VT Boost.
          totalVotes: [...counts.values()].reduce((sum, count) => sum + count, 0),
          uniqueVoters: uniqueVotersByPoll.get(pollId) || 0
        };
      });
      return res.json({ success: true, polls, viewer: viewer ? { uid: viewer.uid, username: viewer.username } : null, pagination: { limit, offset } });
    } catch (error) {
      return sendVotelyApiError(res, error, "Unable to load polls");
    }
  }
);

// =====================================================
// VOTELY - DATABASE VOTE + OPTIONAL OPTION BOOSTER
// Voting is free. Optional VT Booster is added to the selected option.
// One vote per user per Poll; updates are allowed while Poll is open.
// POST /server/api/votely/votes
// =====================================================
app.post(
  "/server/api/votely/votes",
  verifyVotelyServiceRequest,
  limitVotelyRequests(20, 60 * 1000, (req) => `vote:${req.votelyUserUid || "unknown"}`),
  async (req, res) => {
    const uid = req.votelyUserUid || "";
    const accessToken = typeof req.body?.accessToken === "string" ? req.body.accessToken : "";
    const pollId = String(req.body?.pollId || "");
    const optionId = typeof req.body?.optionId === "string" ? req.body.optionId.trim() : "";
    const boostAmount = req.body?.boostAmount ?? 0;
    const idempotencyKey = typeof req.body?.idempotencyKey === "string" ? req.body.idempotencyKey.trim() : "";

    if (
      !uid || !accessToken || accessToken.length > 4096 ||
      !/^\d{1,20}$/.test(pollId) || !optionId || optionId.length > 100 ||
      !Number.isSafeInteger(boostAmount) || boostAmount < 0 || boostAmount > 1000000000 ||
      !VOTELY_UUID_V4_RE.test(idempotencyKey)
    ) {
      return res.status(400).json({ success: false, error: "INVALID_VOTE_REQUEST", message: "Invalid vote request or Pi session" });
    }

    let conn;
    try {
      await verifyVotelyPiAccessToken(accessToken, uid);
      const user = await getActiveVotelyUser(uid);
      conn = await votelyDb.getConnection();
      await conn.query("SET time_zone = '+00:00'");
      await conn.beginTransaction();

      // Serialize vote and Booster updates for this Poll.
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
      if (!Array.isArray(options)) options = [];
      if (!options.some((option) => String(option.id) === optionId)) {
        throw createVotelyPollError(400, "INVALID_OPTION", "The selected option does not belong to this poll.");
      }
      options = options.map((option) => ({ ...option, booster: Math.max(0, Number(option.booster || 0)) }));

      // A committed Booster debit is the durable idempotency record for retried requests.
      const ledgerKey = `vote:option-booster:${user.id}:${idempotencyKey}`;
      if (boostAmount > 0) {
        const [priorRows] = await conn.query(
          `SELECT amount, balance_after AS balanceAfter, reference_id AS referenceId, metadata
             FROM votely_vt_ledger WHERE idempotency_key = ? LIMIT 1 FOR UPDATE`,
          [ledgerKey]
        );
        if (priorRows.length) {
          let metadata = priorRows[0].metadata || {};
          if (typeof metadata === "string") { try { metadata = JSON.parse(metadata); } catch (_) { metadata = {}; } }
          if (
            Number(priorRows[0].amount) !== -boostAmount || String(priorRows[0].referenceId) !== pollId ||
            String(metadata.optionId || "") !== optionId || Number(metadata.boostAmount) !== boostAmount
          ) {
            throw createVotelyPollError(409, "IDEMPOTENCY_CONFLICT", "This vote request key has already been used.");
          }
          const [countRows] = await conn.query(
            `SELECT option_id, COUNT(*) AS voteCount FROM votely_votes WHERE poll_id = ? GROUP BY option_id`, [pollId]
          );
          const [uniqueVoterRows] = await conn.query(
            `SELECT COUNT(DISTINCT user_id) AS uniqueVoters FROM votely_votes WHERE poll_id = ?`, [pollId]
          );
          const [currentVoteRows] = await conn.query(
            `SELECT option_id AS optionId FROM votely_votes WHERE poll_id = ? AND user_id = ? LIMIT 1`, [pollId, user.id]
          );
          const [currentAccountRows] = await conn.query(
            `SELECT balance FROM votely_vt_accounts WHERE user_id = ? LIMIT 1`, [user.id]
          );
          const counts = new Map(countRows.map((row) => [String(row.option_id), Number(row.voteCount)]));
          const resultOptions = options.map((option) => ({
            id: String(option.id), text: String(option.text), votes: counts.get(String(option.id)) || 0,
            booster: Math.max(0, Number(option.booster || 0))
          })).sort((a, b) => b.booster - a.booster);
          await conn.commit();
          return res.json({
            success: true, alreadyProcessed: true, pollId,
            myVote: currentVoteRows.length ? String(currentVoteRows[0].optionId) : optionId,
            firstVote: false, voteChanged: false,
            options: resultOptions, totalVotes: resultOptions.reduce((sum, option) => sum + option.votes, 0),
            uniqueVoters: Number(uniqueVoterRows[0]?.uniqueVoters || 0),
            resultsVisible: true, vt: { debited: boostAmount + Number(metadata.firstVoteCost || 0), balanceAfter: currentAccountRows.length ? String(currentAccountRows[0].balance) : null }
          });
        }
      }

      const [existingVotes] = await conn.query(
        `SELECT id, option_id AS optionId
           FROM votely_votes WHERE poll_id = ? AND user_id = ? LIMIT 1 FOR UPDATE`,
        [pollId, user.id]
      );
      const isFirstVote = existingVotes.length === 0;
      const firstVoteCost = isFirstVote ? 1 : 0;
      const totalDebit = firstVoteCost + boostAmount;
      let balanceAfter = null;

      // First vote costs 1 VT. Changing an existing vote is free.
      // An explicitly selected option Booster is charged in addition to the first-vote cost.
      if (totalDebit > 0) {
        const [accountRows] = await conn.query(
          `SELECT balance FROM votely_vt_accounts WHERE user_id = ? LIMIT 1 FOR UPDATE`,
          [user.id]
        );
        if (!accountRows.length) {
          throw createVotelyPollError(409, "VT_ACCOUNT_NOT_FOUND", "Votely VT account is unavailable");
        }
        const currentBalance = BigInt(accountRows[0].balance);
        const debit = BigInt(totalDebit);
        if (currentBalance < debit) {
          throw createVotelyPollError(409, "INSUFFICIENT_VT", isFirstVote
            ? `Your first vote costs 1 VT, plus ${boostAmount} VT for the selected Booster.`
            : "Not enough VT for this option Booster.");
        }

        let runningBalance = currentBalance;
        if (firstVoteCost > 0) {
          runningBalance -= BigInt(firstVoteCost);
          await conn.query(
            `INSERT INTO votely_vt_ledger
              (user_id, amount, balance_after, transaction_type, reference_id, idempotency_key, description, metadata)
             VALUES (?, -1, ?, 'poll_boost', ?, ?, ?, ?)`,
            [
              user.id, runningBalance.toString(), pollId, `vote:first:${user.id}:${idempotencyKey}`,
              `First vote on poll #${pollId}`,
              JSON.stringify({ action: "poll_first_vote", pollId, optionId, cost: 1, idempotencyKey })
            ]
          );
        }

        if (boostAmount > 0) {
          runningBalance -= BigInt(boostAmount);
          const updatedOptions = options.map((option) => ({
            ...option,
            booster: Math.max(0, Number(option.booster || 0)) + (String(option.id) === optionId ? boostAmount : 0)
          }));
          await conn.query(
            `UPDATE votely_polls SET options = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [JSON.stringify(updatedOptions), pollId]
          );
          options = updatedOptions;
          await conn.query(
            `INSERT INTO votely_vt_ledger
              (user_id, amount, balance_after, transaction_type, reference_id, idempotency_key, description, metadata)
             VALUES (?, ?, ?, 'poll_boost', ?, ?, ?, ?)`,
            [
              user.id, -boostAmount, runningBalance.toString(), pollId, ledgerKey,
              `Option Booster: ${boostAmount} VT on poll #${pollId}`,
              JSON.stringify({ action: "option_booster", pollId, optionId, boostAmount, firstVoteCost, idempotencyKey })
            ]
          );
        }

        balanceAfter = runningBalance.toString();
        await conn.query(
          `UPDATE votely_vt_accounts SET balance = ? WHERE user_id = ?`,
          [balanceAfter, user.id]
        );
      }

      if (isFirstVote) {
        await conn.query(
          `INSERT INTO votely_votes (poll_id, user_id, option_id) VALUES (?, ?, ?)`,
          [pollId, user.id, optionId]
        );
      } else {
        await conn.query(
          `UPDATE votely_votes SET option_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [optionId, existingVotes[0].id]
        );
      }

      const [countRows] = await conn.query(
        `SELECT option_id, COUNT(*) AS voteCount
           FROM votely_votes WHERE poll_id = ? GROUP BY option_id`, [pollId]
      );
      const [uniqueVoterRows] = await conn.query(
        `SELECT COUNT(DISTINCT user_id) AS uniqueVoters FROM votely_votes WHERE poll_id = ?`, [pollId]
      );
      const uniqueVoters = Number(uniqueVoterRows[0]?.uniqueVoters || 0);
      const counts = new Map(countRows.map((row) => [String(row.option_id), Number(row.voteCount)]));
      const resultOptions = options.map((option) => ({
        id: String(option.id), text: String(option.text), votes: counts.get(String(option.id)) || 0,
        booster: Math.max(0, Number(option.booster || 0))
      })).sort((a, b) => b.booster - a.booster);

      if (balanceAfter === null) {
        const [currentAccountRows] = await conn.query(
          `SELECT balance FROM votely_vt_accounts WHERE user_id = ? LIMIT 1`, [user.id]
        );
        balanceAfter = currentAccountRows.length ? String(currentAccountRows[0].balance) : null;
      }
      await conn.commit();
      return res.json({
        success: true, pollId, myVote: optionId, firstVote: isFirstVote,
        voteChanged: !isFirstVote && String(existingVotes[0].optionId) !== optionId,
        options: resultOptions, totalVotes: resultOptions.reduce((sum, option) => sum + option.votes, 0),
        uniqueVoters,
        resultsVisible: true, vt: { debited: totalDebit, balanceAfter }
      });
    } catch (error) {
      if (conn) { try { await conn.rollback(); } catch (_) {} }
      if (error?.code && error?.statusCode) {
        return res.status(error.statusCode).json({ success: false, error: error.code, message: error.message });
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
  "/server/api/votely/pi-test/approve",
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
  "/server/api/votely/pi-test/complete",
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

};
