'use strict';

const db = require('./db');

// ── USERS ─────────────────────────────────────────────────────────────────────

const upsertUser = db.prepare(`
  INSERT INTO users (telegram_id, username, first_name, last_name)
  VALUES (@telegramId, @username, @firstName, @lastName)
  ON CONFLICT(telegram_id) DO UPDATE SET
    username   = excluded.username,
    first_name = excluded.first_name,
    last_name  = excluded.last_name,
    last_seen  = datetime('now')
`);
const getUser         = db.prepare('SELECT * FROM users WHERE telegram_id = ?');
const getUserByUsername = db.prepare("SELECT * FROM users WHERE LOWER(username) = LOWER(?)");
const getAllUsers      = db.prepare('SELECT * FROM users ORDER BY created_at DESC');
const searchUsers      = db.prepare(`
  SELECT * FROM users
  WHERE
    CAST(telegram_id AS TEXT) LIKE ?
    OR LOWER(username)    LIKE ?
    OR LOWER(first_name)  LIKE ?
    OR LOWER(last_name)   LIKE ?
  ORDER BY created_at DESC
  LIMIT 20
`);
const updateBalance   = db.prepare('UPDATE users SET balance = balance + ? WHERE telegram_id = ?');
const banUser         = db.prepare('UPDATE users SET is_banned = ? WHERE telegram_id = ?');

// ── PRODUCTS ──────────────────────────────────────────────────────────────────

const getAllActiveProducts = db.prepare(`
  SELECT p.*,
    (SELECT COUNT(*) FROM stock WHERE product_id = p.id AND is_sold = 0) AS stock_count
  FROM products p
  WHERE p.is_active = 1
  ORDER BY p.display_order ASC, p.id ASC
`);

const getAllProductsForSorting = db.prepare(`
  SELECT id, title, display_order, is_active
  FROM products
  ORDER BY display_order ASC, id ASC
`);

const updateDisplayOrder = db.prepare(`
  UPDATE products SET display_order = ? WHERE id = ?
`);

const getProduct = db.prepare(`
  SELECT p.*,
    (SELECT COUNT(*) FROM stock WHERE product_id = p.id AND is_sold = 0) AS stock_count
  FROM products p WHERE p.id = ?
`);

const insertProduct = db.prepare(`
  INSERT INTO products
    (title, description, warranty, price, requires_email, image_file_id,
     stock_quantity, sales_count)
  VALUES
    (@title, @description, @warranty, @price, @requiresEmail, @imageFileId,
     @stockQuantity, @salesCount)
`);

const softDeleteProduct = db.prepare('UPDATE products SET is_active = 0 WHERE id = ?');

// Update stock_quantity by adding delta (can be negative for purchases)
const adjustStockQuantity = db.prepare(`
  UPDATE products
  SET stock_quantity = MAX(0, stock_quantity + ?)
  WHERE id = ?
`);

// Set stock_quantity to an exact value
const setStockQuantity = db.prepare(`
  UPDATE products SET stock_quantity = MAX(0, ?) WHERE id = ?
`);

// Increment sales_count (for real purchases)
const incrementSalesCount = db.prepare(`
  UPDATE products SET sales_count = sales_count + ? WHERE id = ?
`);

// ── STOCK (line items) ─────────────────────────────────────────────────────────

const insertStockItem  = db.prepare('INSERT INTO stock (product_id, content) VALUES (?, ?)');
const getAvailableStock = db.prepare('SELECT * FROM stock WHERE product_id = ? AND is_sold = 0 LIMIT ?');
const getStockItems    = db.prepare('SELECT * FROM stock WHERE product_id = ? AND is_sold = 0 ORDER BY id');
const getStockCount    = db.prepare('SELECT COUNT(*) AS cnt FROM stock WHERE product_id = ? AND is_sold = 0');
const markStockSold    = db.prepare("UPDATE stock SET is_sold = 1, order_id = ?, sold_at = datetime('now') WHERE id = ?");
const clearUnsoldStock = db.prepare('DELETE FROM stock WHERE product_id = ? AND is_sold = 0');
const incrementSoldCount = db.prepare('UPDATE products SET sold_count = sold_count + ? WHERE id = ?');

// ── ORDERS ────────────────────────────────────────────────────────────────────

const insertOrder = db.prepare(`
  INSERT INTO orders (user_id, product_id, quantity, email, total_price)
  VALUES (@userId, @productId, @quantity, @email, @totalPrice)
`);
const getOrder = db.prepare(`
  SELECT o.*, p.title AS product_title, p.price AS product_price
  FROM orders o LEFT JOIN products p ON o.product_id = p.id
  WHERE o.id = ?
`);
const getUserOrders = db.prepare(`
  SELECT o.*, p.title AS product_title
  FROM orders o LEFT JOIN products p ON o.product_id = p.id
  WHERE o.user_id = ?
  ORDER BY o.created_at DESC LIMIT 20
`);
const getAllOrders = db.prepare(`
  SELECT o.*, p.title AS product_title, u.username
  FROM orders o
  LEFT JOIN products p ON o.product_id = p.id
  LEFT JOIN users u ON o.user_id = u.telegram_id
  ORDER BY o.created_at DESC LIMIT 50
`);
const updateOrderStatus = db.prepare('UPDATE orders SET status = ? WHERE id = ?');
const completeOrder     = db.prepare(`
  UPDATE orders
  SET status = 'delivered', delivered_content = ?, payment_method = ?, paid_at = datetime('now')
  WHERE id = ?
`);

// ── TRANSACTIONS ──────────────────────────────────────────────────────────────

const insertTransaction  = db.prepare(`
  INSERT INTO transactions (user_id, type, amount, description, ref_id, order_id)
  VALUES (@userId, @type, @amount, @description, @refId, @orderId)
`);
const isRefIdUsed        = db.prepare('SELECT id FROM transactions WHERE ref_id = ?');
const getUserTransactions = db.prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20');
const getTransactionById = db.prepare('SELECT * FROM transactions WHERE id = ?');

// ── NOWPAYMENTS ───────────────────────────────────────────────────────────────
// Legacy — kept only for backward DB compatibility on Railway. Not used anywhere.

const insertInvoice = db.prepare(`
  INSERT INTO nowpayments_invoices
    (telegram_user_id, order_id, amount, invoice_id, invoice_url, purpose, related_order_id)
  VALUES
    (@telegramUserId, @orderId, @amount, @invoiceId, @invoiceUrl, @purpose, @relatedOrderId)
`);
const getInvoiceByOrderId   = db.prepare('SELECT * FROM nowpayments_invoices WHERE order_id = ?');
const getInvoiceByPaymentId = db.prepare('SELECT * FROM nowpayments_invoices WHERE payment_id = ?');
const updateInvoice         = db.prepare(`
  UPDATE nowpayments_invoices
  SET payment_id = COALESCE(@paymentId, payment_id),
      payment_status = COALESCE(@paymentStatus, payment_status),
      updated_at = datetime('now')
  WHERE order_id = @orderId
`);
const markInvoiceCredited = db.prepare(`
  UPDATE nowpayments_invoices
  SET credited = 1, payment_status = 'finished',
      tx_hash = COALESCE(?, tx_hash), updated_at = datetime('now')
  WHERE order_id = ? AND credited = 0
`);
const isInvoiceCredited = db.prepare('SELECT credited FROM nowpayments_invoices WHERE order_id = ?');

// ── BEP20 DEPOSITS (manual USDT BEP20 + Etherscan V2) ─────────────────────────

const insertBep20Deposit = db.prepare(`
  INSERT INTO bep20_deposits (user_id, tx_hash, amount, currency, network, from_addr, to_addr, status)
  VALUES (@userId, @txHash, @amount, @currency, @network, @fromAddr, @toAddr, @status)
`);
const getBep20DepositByHash = db.prepare(
  'SELECT * FROM bep20_deposits WHERE LOWER(tx_hash) = LOWER(?)'
);

// Generic used-TxID table (Binance API verified deposits, TRC20 + BEP20)
const insertUsedTxid = db.prepare(`
  INSERT INTO used_txids (txid, user_id, amount, network, asset, address)
  VALUES (@txid, @userId, @amount, @network, @asset, @address)
`);
const getUsedTxid = db.prepare('SELECT * FROM used_txids WHERE txid = ? COLLATE NOCASE');

// CryptoBot invoices
const insertCryptobotInvoice = db.prepare(`
  INSERT INTO cryptobot_invoices (invoice_id, user_id, asset, amount, pay_url)
  VALUES (@invoiceId, @userId, @asset, @amount, @payUrl)
`);
const getCryptobotInvoiceById = db.prepare('SELECT * FROM cryptobot_invoices WHERE invoice_id = ?');
const markCryptobotPaid = db.prepare(`
  UPDATE cryptobot_invoices
  SET status = 'paid', credited = 1, paid_at = datetime('now')
  WHERE invoice_id = ? AND credited = 0
`);
const getActiveCryptobotInvoicesForUser = db.prepare(`
  SELECT * FROM cryptobot_invoices
  WHERE user_id = ? AND status = 'active'
  ORDER BY created_at DESC
  LIMIT 5
`);



// ── PENDING PAYMENTS ──────────────────────────────────────────────────────────

const insertPendingPayment = db.prepare(`
  INSERT INTO pending_payments (user_id, amount, order_id, type)
  VALUES (@userId, @amount, @orderId, @type)
`);
const updatePendingPayment = db.prepare('UPDATE pending_payments SET status = ?, ref_id = ? WHERE id = ?');
const getPendingPayments   = db.prepare(`
  SELECT pp.*, u.username, u.first_name
  FROM pending_payments pp LEFT JOIN users u ON pp.user_id = u.telegram_id
  WHERE pp.status = 'waiting' ORDER BY pp.created_at DESC
`);

// ── SUPPORT TICKETS ───────────────────────────────────────────────────────────

const insertTicket  = db.prepare('INSERT INTO support_tickets (user_id, message) VALUES (?, ?)');
const getTicket     = db.prepare('SELECT * FROM support_tickets WHERE id = ?');
const replyTicket   = db.prepare(`
  UPDATE support_tickets SET admin_reply = ?, status = 'closed', replied_at = datetime('now') WHERE id = ?
`);
const getOpenTickets = db.prepare(`
  SELECT st.*, u.username, u.first_name
  FROM support_tickets st LEFT JOIN users u ON st.user_id = u.telegram_id
  WHERE st.status = 'open' ORDER BY st.created_at DESC
`);

// ── REFERRALS ─────────────────────────────────────────────────────────────────

const insertReferral      = db.prepare('INSERT OR IGNORE INTO referrals (referrer_id, referred_id) VALUES (?, ?)');
const getReferralByReferred = db.prepare('SELECT * FROM referrals WHERE referred_id = ?');
const markReferralRewarded = db.prepare(`
  UPDATE referrals SET reward_paid = 1, rewarded_at = datetime('now') WHERE referred_id = ?
`);
const getReferralStats = db.prepare(`
  SELECT COUNT(*) AS total_referred, SUM(reward_paid) AS rewarded_count
  FROM referrals WHERE referrer_id = ?
`);

// ── SETTINGS ──────────────────────────────────────────────────────────────────

const getSetting = db.prepare('SELECT value FROM settings WHERE key = ?');
const setSetting = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');

// ── BACK-IN-STOCK NOTIFICATIONS ───────────────────────────────────────────────

const subscribeBackInStock = db.prepare(`
  INSERT OR IGNORE INTO back_in_stock_notifications (user_id, product_id) VALUES (?, ?)
`);

const isSubscribedBackInStock = db.prepare(`
  SELECT id FROM back_in_stock_notifications WHERE user_id = ? AND product_id = ?
`);

const getBackInStockSubscribers = db.prepare(`
  SELECT DISTINCT user_id FROM back_in_stock_notifications WHERE product_id = ?
`);

const clearBackInStockSubscriptions = db.prepare(`
  DELETE FROM back_in_stock_notifications WHERE product_id = ?
`);

// ── STATISTICS ────────────────────────────────────────────────────────────────

const getStats = () => ({
  totalUsers:  db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
  newToday:    db.prepare("SELECT COUNT(*) AS n FROM users WHERE created_at >= date('now','-1 day')").get().n,
  totalOrders: db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,
  delivered:   db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'delivered'").get().n,
  pending:     db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending'").get().n,
  revenue:     db.prepare("SELECT COALESCE(SUM(total_price),0) AS r FROM orders WHERE status='delivered'").get().r,
  topProducts: db.prepare('SELECT title, sales_count, sold_count FROM products ORDER BY sales_count DESC LIMIT 5').all(),
});

// ── PROFIT STATISTICS ─────────────────────────────────────────────────────────

// Profit = revenue - cost (cost = cost_price × quantity)
const profitQuery = (whereClause) => `
  SELECT
    COALESCE(SUM(o.total_price), 0)                                            AS revenue,
    COALESCE(SUM(COALESCE(p.cost_price, 0) * o.quantity), 0)                   AS cost,
    COALESCE(SUM(o.total_price) - SUM(COALESCE(p.cost_price, 0) * o.quantity), 0) AS net_profit,
    COUNT(*) AS orders_count
  FROM orders o
  LEFT JOIN products p ON o.product_id = p.id
  WHERE o.status = 'delivered' AND ${whereClause}
`;

const getProfitToday = () =>
  db.prepare(profitQuery("date(o.paid_at) = date('now')")).get();

const getProfitLast7Days = () =>
  db.prepare(profitQuery("o.paid_at >= datetime('now','-7 days')")).get();

const getProfitThisMonth = () =>
  db.prepare(profitQuery("strftime('%Y-%m', o.paid_at) = strftime('%Y-%m','now')")).get();

const getProfitByDay = () =>
  db.prepare(`
    SELECT
      date(o.paid_at) AS day,
      COALESCE(SUM(o.total_price), 0) AS revenue,
      COALESCE(SUM(COALESCE(p.cost_price, 0) * o.quantity), 0) AS cost,
      COALESCE(SUM(o.total_price) - SUM(COALESCE(p.cost_price, 0) * o.quantity), 0) AS net_profit,
      COUNT(*) AS orders_count
    FROM orders o
    LEFT JOIN products p ON o.product_id = p.id
    WHERE o.status='delivered' AND o.paid_at IS NOT NULL
    GROUP BY day
    ORDER BY day DESC
    LIMIT 30
  `).all();

// ── REFUNDS ───────────────────────────────────────────────────────────────────

const insertRefund = db.prepare(`
  INSERT INTO refunds (order_id, user_id, product_id, original_price, refund_amount, warranty_days, end_date)
  VALUES (@orderId, @userId, @productId, @originalPrice, @refundAmount, @warrantyDays, @endDate)
`);
const getRefundByOrderId = db.prepare('SELECT * FROM refunds WHERE order_id = ?');

// ── EMOJI LIBRARY ─────────────────────────────────────────────────────────────

const insertEmoji = db.prepare(`
  INSERT INTO emoji_library (name, emoji_id, fallback)
  VALUES (?, ?, ?)
`);
const getAllEmojis = db.prepare('SELECT * FROM emoji_library ORDER BY name ASC');
const getEmojiByName = db.prepare('SELECT * FROM emoji_library WHERE name = ?');
const deleteEmojiById = db.prepare('DELETE FROM emoji_library WHERE id = ?');
const getEmojiById = db.prepare('SELECT * FROM emoji_library WHERE id = ?');

// ── PRE-ORDER PRODUCTS (customer-facing) ──────────────────────────────────────

const getPreorderEnabledProducts = db.prepare(`
  SELECT p.*
  FROM products p
  WHERE p.is_active = 1 AND p.preorder_enabled = 1
  ORDER BY p.display_order ASC, p.id ASC
`);

// ── PREORDERS ─────────────────────────────────────────────────────────────────

const insertPreorder = db.prepare(`
  INSERT INTO preorders (order_id, user_id, product_id, quantity, email, total_paid, payment_method, status)
  VALUES (@orderId, @userId, @productId, @quantity, @email, @totalPaid, @paymentMethod, 'reserved')
`);

const getAllPreorders = db.prepare(`
  SELECT pr.*, p.title AS product_title, u.username, u.first_name
  FROM preorders pr
  LEFT JOIN products p ON pr.product_id = p.id
  LEFT JOIN users u    ON pr.user_id    = u.telegram_id
  ORDER BY pr.created_at DESC
`);

const getReservedPreordersByProduct = db.prepare(`
  SELECT pr.*, u.username, u.first_name
  FROM preorders pr
  LEFT JOIN users u ON pr.user_id = u.telegram_id
  WHERE pr.product_id = ? AND pr.status = 'reserved'
  ORDER BY pr.created_at ASC
`);

const getPreorderById = db.prepare('SELECT * FROM preorders WHERE id = ?');

const updatePreorderStatus = db.prepare(`
  UPDATE preorders SET status = ?, delivered_content = ?, delivered_at = datetime('now')
  WHERE id = ?
`);

const incrementPreorderCount = db.prepare(`
  UPDATE products SET preorder_count = preorder_count + ? WHERE id = ?
`);

const getPreorderStats = db.prepare(`
  SELECT
    COUNT(*) AS total,
    SUM(CASE WHEN status='reserved' THEN 1 ELSE 0 END)  AS reserved,
    SUM(CASE WHEN status='delivered' THEN 1 ELSE 0 END) AS delivered,
    COALESCE(SUM(total_paid), 0) AS total_revenue
  FROM preorders
`);

// ── Compound helpers ──────────────────────────────────────────────────────────

function upsertAndGetUser({ telegramId, username, firstName, lastName }) {
  upsertUser.run({ telegramId, username, firstName, lastName });
  return getUser.get(telegramId);
}

function addStockItems(productId, lines) {
  let count = 0;
  const insert = db.transaction((items) => {
    for (const line of items) {
      const trimmed = line.trim();
      if (trimmed) { insertStockItem.run(productId, trimmed); count++; }
    }
  });
  insert(lines);
  return count;
}

/**
 * Deliver an order atomically.
 * Uses product_items table (key/account) when available items exist,
 * falls back to legacy stock table otherwise.
 * Returns delivered content string or null if no stock.
 */
function deliverOrder(orderId, productId, quantity, paymentMethod, userId) {
  const items = require('./items');

  return db.transaction(() => {
    // Prefer product_items if any available
    const availCount = items.getAvailableCount(productId);

    let content;
    if (availCount > 0) {
      // Deliver from product_items
      const deliveredParts = [];
      for (let i = 0; i < quantity; i++) {
        const part = items.deliverItem(productId, userId, orderId);
        if (!part) return null;
        deliveredParts.push(part);
      }
      content = deliveredParts.join('\n\n');
    } else {
      // Legacy fallback: use old stock table
      const stockItems = getAvailableStock.all(productId, quantity);
      if (stockItems.length < quantity) return null;
      for (const item of stockItems) markStockSold.run(orderId, item.id);
      content = stockItems.map((i) => i.content).join('\n');
    }

    completeOrder.run(content, paymentMethod, orderId);
    incrementSoldCount.run(quantity, productId);
    incrementSalesCount.run(quantity, productId);
    adjustStockQuantity.run(-quantity, productId);
    return content;
  })();
}

function payReferralReward(referredId, rewardAmount) {
  return db.transaction(() => {
    const referral = getReferralByReferred.get(referredId);
    if (!referral || referral.reward_paid) return null;

    const referrerId = referral.referrer_id;
    updateBalance.run(rewardAmount, referrerId);
    insertTransaction.run({
      userId: referrerId,
      type: 'referral',
      amount: rewardAmount,
      description: `Referral reward for user ${referredId}`,
      refId: null,
      orderId: null,
    });
    markReferralRewarded.run(referredId);
    return referrerId;
  })();
}

// ── CASHBACK REFERRAL — pays % of every purchase to referrer for life ────────
const updateUserLanguage = db.prepare('UPDATE users SET language = ? WHERE telegram_id = ?');

function payCashbackReferral(referredUserId, orderTotal, orderId) {
  return db.transaction(() => {
    // Check if cashback is enabled
    const enabled = getSetting.get('referral_cashback_enabled')?.value;
    if (enabled !== '1') return null;

    // Check minimum order threshold (anti-fraud)
    const minRow = getSetting.get('referral_min_order');
    const minOrder = minRow ? parseFloat(minRow.value) : 5.0;
    if (orderTotal < minOrder) return { skipped: 'below_minimum', minOrder };

    // Get the cashback percentage (default 2%)
    const pctRow = getSetting.get('referral_cashback_pct');
    const pct = pctRow ? parseFloat(pctRow.value) : 2.0;
    if (isNaN(pct) || pct <= 0) return null;

    // Find the referrer
    const referral = getReferralByReferred.get(referredUserId);
    if (!referral) return null;
    const referrerId = referral.referrer_id;
    if (!referrerId || referrerId === referredUserId) return null;

    // Calculate cashback amount
    const cashback = parseFloat(((orderTotal * pct) / 100).toFixed(2));
    if (cashback < 0.01) return null;

    // Credit referrer
    updateBalance.run(cashback, referrerId);
    insertTransaction.run({
      userId: referrerId,
      type: 'referral_cashback',
      amount: cashback,
      description: `${pct}% cashback from order #${orderId} by user ${referredUserId}`,
      refId: null,
      orderId,
    });
    return { referrerId, cashback, pct };
  })();
}

// Referral cashback statistics for a user
const getReferralCashbackStats = db.prepare(`
  SELECT
    (SELECT COUNT(*) FROM referrals WHERE referrer_id = ?) AS total_referrals,
    (SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE user_id = ? AND type IN ('referral', 'referral_cashback')) AS total_earned
`);

// ── VIP ──────────────────────────────────────────────────────────────────────
const unlockVIPQuery = db.prepare("UPDATE users SET is_vip = 1, vip_unlocked_at = datetime('now') WHERE telegram_id = ?");
const isVIPQuery = db.prepare('SELECT is_vip FROM users WHERE telegram_id = ?');
const countVIPsQuery = db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_vip = 1');
const countReferralsForUser = db.prepare('SELECT COUNT(*) AS count FROM referrals WHERE referrer_id = ?');

// Count referrals where at least one of the invited users has bought (paid order)
const countReferralsWithPurchaseQuery = db.prepare(`
  SELECT COUNT(DISTINCT r.referred_id) AS count
  FROM referrals r
  WHERE r.referrer_id = ?
    AND EXISTS (
      SELECT 1 FROM orders o
      WHERE o.user_id = r.referred_id
        AND o.status IN ('delivered', 'paid')
    )
`);

// Has any invitee made any purchase?
const hasAnyInviteePurchasedQuery = db.prepare(`
  SELECT COUNT(*) AS count
  FROM referrals r
  WHERE r.referrer_id = ?
    AND EXISTS (
      SELECT 1 FROM orders o
      WHERE o.user_id = r.referred_id
        AND o.status IN ('delivered', 'paid')
    )
`);

// ── REFUND REQUESTS ──────────────────────────────────────────────────────────
const insertRefundRequest = db.prepare(`
  INSERT INTO refund_requests (user_id, order_id, reason, amount, affected_account, photo_file_id, refund_method, crypto_network, wallet_address)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const getUserRefundRequests = db.prepare(`
  SELECT rr.*, p.title AS product_title, o.total_price, o.created_at AS order_date
  FROM refund_requests rr
  LEFT JOIN orders o ON o.id = rr.order_id
  LEFT JOIN products p ON p.id = o.product_id
  WHERE rr.user_id = ?
  ORDER BY rr.id DESC LIMIT 20
`);
const getAllRefundRequests = db.prepare(`
  SELECT rr.*, p.title AS product_title, o.total_price,
    u.username AS username, u.first_name AS first_name
  FROM refund_requests rr
  LEFT JOIN orders o ON o.id = rr.order_id
  LEFT JOIN products p ON p.id = o.product_id
  LEFT JOIN users u ON u.telegram_id = rr.user_id
  ORDER BY rr.id DESC LIMIT 50
`);
const getRefundRequestById = db.prepare(`
  SELECT rr.*, p.title AS product_title, o.total_price, o.created_at AS order_date
  FROM refund_requests rr
  LEFT JOIN orders o ON o.id = rr.order_id
  LEFT JOIN products p ON p.id = o.product_id
  WHERE rr.id = ?
`);
const getPendingRefundForOrder = db.prepare(`
  SELECT * FROM refund_requests WHERE order_id = ? AND status = 'pending'
`);
const updateRefundRequestStatus = db.prepare(`
  UPDATE refund_requests SET status = ?, admin_note = ?, amount = ?, method = ?, resolved_at = datetime('now')
  WHERE id = ?
`);

module.exports = {
  // Users
  upsertAndGetUser,
  getUser:      (id)    => getUser.get(id),
  getUserByUsername: (username) => getUserByUsername.get(username.replace(/^@/, '')),
  getAllUsers:   ()      => getAllUsers.all(),
  setUserLanguage: (id, lang) => updateUserLanguage.run(lang, id),
  getUserLanguage: (id) => {
    const u = getUser.get(id);
    return (u && u.language) ? u.language : 'en';
  },
  searchUsers: (query) => {
    const q = `%${String(query).toLowerCase()}%`;
    return searchUsers.all(q, q, q, q);
  },
  updateBalance:(id, a) => updateBalance.run(a, id),
  banUser:      (id, b) => banUser.run(b ? 1 : 0, id),

  // Products
  getAllActiveProducts: () => getAllActiveProducts.all(),
  getAllProductsForSorting: () => getAllProductsForSorting.all(),

  // Preorders
  // Emoji Library
  addEmoji: (name, emojiId, fallback = '🎁') => {
    try { return insertEmoji.run(name, emojiId, fallback); }
    catch (e) { return null; }
  },
  getAllEmojis: () => getAllEmojis.all(),
  getEmojiByName: (name) => getEmojiByName.get(name),
  getEmojiById: (id) => getEmojiById.get(id),
  deleteEmoji: (id) => deleteEmojiById.run(id),

  getPreorderEnabledProducts: () => getPreorderEnabledProducts.all(),
  createPreorder: (data) => insertPreorder.run(data),
  getAllPreorders: () => getAllPreorders.all(),
  getReservedPreordersByProduct: (productId) => getReservedPreordersByProduct.all(productId),
  getPreorderById: (id) => getPreorderById.get(id),
  markPreorderDelivered: (id, content) => updatePreorderStatus.run('delivered', content, id),
  markPreorderRefunded: (id) => updatePreorderStatus.run('refunded', null, id),
  incrementPreorderCount: (productId, qty) => incrementPreorderCount.run(qty, productId),
  getPreorderStats: () => getPreorderStats.get(),
  setDisplayOrder: (id, order) => updateDisplayOrder.run(order, id),
  getProduct:          (id) => getProduct.get(id),
  insertProduct: (data) => {
    const res = insertProduct.run({
      ...data,
      stockQuantity: data.stockQuantity || 0,
      salesCount:    data.salesCount    || 0,
    });
    return res.lastInsertRowid;
  },
  updateProduct: (id, field, value) => {
    const allowed = [
      'title','description','price','warranty',
      'requires_email','image_file_id','is_active',
      'stock_quantity','sales_count',
      'bulk_min_qty','bulk_discount','instruction','display_order',
      'preorder_enabled','preorder_max','preorder_count',
      'cost_price','premium_emoji_id',
    ];
    if (!allowed.includes(field)) throw new Error(`Field ${field} not allowed`);
    db.prepare(`UPDATE products SET ${field} = ? WHERE id = ?`).run(value, id);
  },
  softDeleteProduct: (id) => softDeleteProduct.run(id),

  // Stock quantity (numeric counter on products)
  adjustStockQuantity: (id, delta) => {
    const before = getProduct.get(id);
    adjustStockQuantity.run(delta, id);
    const after = getProduct.get(id);
    return { before: before?.stock_quantity || 0, after: after?.stock_quantity || 0 };
  },
  setStockQuantity: (id, qty) => {
    setStockQuantity.run(Math.max(0, qty), id);
    return getProduct.get(id)?.stock_quantity || 0;
  },
  setSalesCount: (id, count) => {
    db.prepare('UPDATE products SET sales_count = MAX(0, ?) WHERE id = ?').run(count, id);
  },

  // Stock (line items)
  addStockItems,
  getAvailableStock: (id, qty) => getAvailableStock.all(id, qty),
  getStockItems:     (id)      => getStockItems.all(id),
  getStockCount:     (id)      => getStockCount.get(id).cnt,
  clearUnsoldStock:  (id)      => clearUnsoldStock.run(id),

  // Orders
  createOrder: (data) => {
    const res = insertOrder.run(data);
    return res.lastInsertRowid;
  },
  getOrder:         (id) => getOrder.get(id),
  getUserOrders:    (id) => getUserOrders.all(id),
  getAllOrders:      ()  => getAllOrders.all(),
  updateOrderStatus:(id, status) => updateOrderStatus.run(status, id),
  deliverOrder,

  // Transactions
  addTransaction:    (data) => insertTransaction.run(data),
  isRefIdUsed:       (ref)  => !!isRefIdUsed.get(ref),
  getUserTransactions:(id)  => getUserTransactions.all(id),
  getTransactionById: (id) => getTransactionById.get(id),

  // VIP
  unlockVIP: (userId) => unlockVIPQuery.run(userId),
  isVIP: (userId) => {
    const r = isVIPQuery.get(userId);
    return r && r.is_vip === 1;
  },
  countVIPs: () => countVIPsQuery.get().count,
  countReferrals: (userId) => countReferralsForUser.get(userId).count,
  countReferralsWithPurchase: (userId) => countReferralsWithPurchaseQuery.get(userId).count,
  hasAnyInviteePurchased: (userId) => hasAnyInviteePurchasedQuery.get(userId).count > 0,

  // Refund Requests
  addRefundRequest: (data) => insertRefundRequest.run(
    data.userId, data.orderId, data.reason || '', data.amount || 0,
    data.affectedAccount || null, data.photoFileId || null,
    data.refundMethod || null, data.cryptoNetwork || null, data.walletAddress || null
  ),
  getUserRefundRequests: (userId) => getUserRefundRequests.all(userId),
  getAllRefundRequests: () => getAllRefundRequests.all(),
  getRefundRequestById: (id) => getRefundRequestById.get(id),
  getPendingRefundForOrder: (orderId) => getPendingRefundForOrder.get(orderId),
  updateRefundRequest: (id, status, note, amount, method) =>
    updateRefundRequestStatus.run(status, note || null, amount || 0, method || null, id),

  // NOWPayments (legacy, kept for DB compat — not used in code)
  saveInvoice: (data) => {
    const res = insertInvoice.run({
      ...data,
      purpose:        data.purpose        || 'wallet_topup',
      relatedOrderId: data.relatedOrderId || null,
    });
    return res.lastInsertRowid;
  },
  getInvoiceByOrderId:   (id) => getInvoiceByOrderId.get(id),
  getInvoiceByPaymentId: (id) => getInvoiceByPaymentId.get(id),
  updateInvoice: (orderId, paymentId, paymentStatus) =>
    updateInvoice.run({ orderId, paymentId, paymentStatus }),
  markInvoiceCredited: (orderId, txHash) =>
    markInvoiceCredited.run(txHash || null, orderId),
  isInvoiceCredited: (orderId) => {
    const row = isInvoiceCredited.get(orderId);
    return row ? row.credited === 1 : false;
  },

  // BEP20 deposits (legacy table, kept for compatibility)
  isBep20TxUsed: (txHash) => !!getBep20DepositByHash.get(txHash),
  saveBep20Deposit: (data) => {
    const res = insertBep20Deposit.run({
      currency: 'USDT',
      network:  'BEP20',
      status:   'completed',
      fromAddr: null,
      toAddr:   null,
      ...data,
    });
    return res.lastInsertRowid;
  },

  // Generic used-TxID checks (Binance verified deposits — TRC20 + BEP20 + Binance Pay)
  isTxidUsed: (txid) => !!getUsedTxid.get(txid),
  saveUsedTxid: (data) => {
    const res = insertUsedTxid.run({
      asset:   'USDT',
      address: null,
      ...data,
    });
    return res.lastInsertRowid;
  },

  // CryptoBot invoices
  saveCryptobotInvoice: (data) => {
    const res = insertCryptobotInvoice.run(data);
    return res.lastInsertRowid;
  },
  getCryptobotInvoice: (invoiceId) => getCryptobotInvoiceById.get(invoiceId),
  markCryptobotInvoicePaid: (invoiceId) => {
    const res = markCryptobotPaid.run(invoiceId);
    return res.changes > 0; // true if it was the first time we mark as paid
  },
  getActiveCryptobotInvoices: (userId) => getActiveCryptobotInvoicesForUser.all(userId),


  // Pending payments
  createPendingPayment: (data) => {
    const res = insertPendingPayment.run(data);
    return res.lastInsertRowid;
  },
  updatePendingPayment: (id, status, refId) => updatePendingPayment.run(status, refId, id),
  getPendingPayments:   () => getPendingPayments.all(),

  // Support
  createTicket:  (userId, message) => { const r = insertTicket.run(userId, message); return r.lastInsertRowid; },
  getTicket:     (id)              => getTicket.get(id),
  replyTicket:   (id, reply)       => replyTicket.run(reply, id),
  getOpenTickets:()                => getOpenTickets.all(),

  // Referrals
  recordReferral: (referrerId, referredId) => {
    if (referrerId === referredId) return { success: false, reason: 'self_referral' };
    // Check if referred user already has any orders or activity (fraud prevention)
    const existing = db.prepare('SELECT * FROM referrals WHERE referred_id = ?').get(referredId);
    if (existing) return { success: false, reason: 'already_referred' };
    // Check if referrer exists
    const referrer = getUser.get(referrerId);
    if (!referrer) return { success: false, reason: 'referrer_not_found' };
    const result = insertReferral.run(referrerId, referredId);
    if (result.changes === 0) return { success: false, reason: 'duplicate' };
    return { success: true, referrerId, referredId };
  },
  payReferralReward,
  payCashbackReferral,
  getReferralStats: (userId) => {
    const row = getReferralStats.get(userId);
    return { totalReferred: row.total_referred || 0, rewardedCount: row.rewarded_count || 0 };
  },

  // Settings
  getSetting: (key, defaultVal = '') => {
    const row = getSetting.get(key);
    return row ? row.value : defaultVal;
  },
  setSetting: (key, value) => setSetting.run(key, String(value)),

  // Back-in-stock notifications
  subscribeBackInStock:  (userId, productId) => subscribeBackInStock.run(userId, productId),
  isSubscribedBackInStock: (userId, productId) => !!isSubscribedBackInStock.get(userId, productId),
  getBackInStockSubscribers:  (productId) => getBackInStockSubscribers.all(productId).map((r) => r.user_id),
  clearBackInStockSubscriptions: (productId) => clearBackInStockSubscriptions.run(productId),

  // Stats
  getStats,
  getProfitToday,
  getProfitLast7Days,
  getProfitThisMonth,
  getProfitByDay,

  // Refunds
  createRefund: (data) => { insertRefund.run(data); },
  getRefundByOrderId: (orderId) => getRefundByOrderId.get(orderId),

  // Delete single stock item by id
  deleteStockItem: (stockId) => db.prepare('DELETE FROM stock WHERE id = ?').run(stockId),
  getStockItemById: (stockId) => db.prepare('SELECT * FROM stock WHERE id = ?').get(stockId),

  // Raw db
  db,
};
