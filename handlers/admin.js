'use strict';

const db      = require('../database/queries');
const session = require('./session');
const { States } = require('./session');
const config  = require('../config');
const {
  adminMainKb, adminProductsKb, adminProductEditFieldsKb, adminStockManageKb,
  adminUsersKb, adminUserActionsKb, adminTicketsKb, adminTicketActionsKb,
  adminOrdersKb, adminSettingsKb, requiresEmailKb, notifTargetKb,
  announcementTargetKb, adminConfirmKb, adminBackKb, confirmZeroStockKb,
  backToProductEditKb, adminProfitsKb, adminRefundConfirmKb, deleteStockItemKb,
  adminSortProductsKb,
  adminPreordersMainKb, adminPreorderProductsKb, adminPreorderSetupKb,
  adminPreordersListKb, adminPreorderDetailKb,
  adminUserOrdersKb, adminUserOrderDetailKb,
  adminResetWalletConfirmKb,
  adminPreorderConfirmDeliverKb,
  adminEmojiLibraryKb,
} = require('../utils/keyboard');
const items = require('../database/items');
const { formatPrice, escapeHtml, expandPremiumEmojis } = require('../utils/format');
const {
  publishToChannel, publishToGroup, broadcastToUsers, autoPublish, autoPublishWithPhoto,
  buildNewProductText, buildStockUpdateText,
  buildLowStockText, buildOutOfStockText, buildPriceDropText,
} = require('../services/notifications');
const { notifyBackInStockSubscribers } = require('./buy');
const logger = require('../utils/logger');

// Pending notification context per admin user
const pendingNotifs = new Map();

// ── Security guard ────────────────────────────────────────────────────────────

/**
 * Returns true if userId is in config.adminIds.
 * Used by EVERY admin function.
 */
function isAdmin(userId) {
  return config.adminIds.includes(userId);
}

/**
 * Rejects non-admin callback queries with a visible alert.
 */
async function rejectNonAdmin(bot, queryId) {
  await bot.answerCallbackQuery(queryId, {
    text: '❌ You are not authorized to use this section.',
    show_alert: true,
  }).catch(() => {});
}

// ── Panel ─────────────────────────────────────────────────────────────────────

async function showAdminPanel(bot, chatId, messageId = null) {
  const text = '🔧 <b>Admin Panel</b>\n\nWelcome, Admin.';
  if (messageId) {
    await bot.editMessageText(text, {
      chat_id: chatId, message_id: messageId,
      parse_mode: 'HTML', reply_markup: adminMainKb(),
    });
  } else {
    await bot.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup: adminMainKb() });
  }
}

// ── startAddProduct ───────────────────────────────────────────────────────────

async function startAddProduct(bot, chatId, userId, messageId) {
  session.set(userId, States.ADMIN_ADD_TITLE, {});
  await bot.editMessageText(
    '➕ <b>Add Product</b>\n\nStep 1/7\n\n📝 Enter product title:',
    { chat_id: chatId, message_id: messageId, parse_mode: 'HTML', reply_markup: adminBackKb() }
  );
}

// ── Text message handler ──────────────────────────────────────────────────────

// Convert any premium custom emojis in the message into [emoji:ID]🎁 markers
// so they survive storage and re-rendering.
function convertCustomEmojisToMarkers(msg) {
  const text = msg.text || msg.caption || '';
  const entities = msg.entities || msg.caption_entities || [];
  if (!text) return text;

  const customEmojis = entities
    .filter(e => e.type === 'custom_emoji' && e.custom_emoji_id);

  if (!customEmojis.length) return text;

  // Telegram offsets are in UTF-16 code units. We need to convert to UTF-16 array.
  // Build the text as an array of UTF-16 units, then replace from end to start.
  const sorted = [...customEmojis].sort((a, b) => b.offset - a.offset);
  let result = text;
  for (const e of sorted) {
    // Slice using UTF-16 indexing (default string operations in JS use UTF-16)
    const before = result.substring(0, e.offset);
    const original = result.substring(e.offset, e.offset + e.length);
    const after = result.substring(e.offset + e.length);
    result = before + `[emoji:${e.custom_emoji_id}]${original}` + after;
  }
  logger.info(`[EMOJI CONVERT] Found ${customEmojis.length} premium emojis, result: ${result.slice(0, 100)}`);
  return result;
}

async function handleAdminText(bot, msg) {
  if (!isAdmin(msg.from.id)) return; // silent drop — already guarded in index.js

  const userId = msg.from.id;
  const chatId = msg.chat.id;

  // ── AUTO-CONVERT premium emojis to [emoji:ID]🎁 markers ──────────
  // This lets admins paste premium emojis directly into product titles, etc.
  const text = convertCustomEmojisToMarkers(msg).trim();

  const sess   = session.get(userId);
  const s      = sess.state;
  const d      = sess.data;

  // ── Product wizard ───────────────────────────────────────────────
  if (s === States.ADMIN_ADD_TITLE) {
    session.set(userId, States.ADMIN_ADD_DESCRIPTION, { title: text });
    await bot.sendMessage(chatId, 'Step 2/7\n\n📋 Enter product description:', { reply_markup: adminBackKb() });
    return;
  }
  if (s === States.ADMIN_ADD_DESCRIPTION) {
    session.update(userId, { description: text });
    session.set(userId, States.ADMIN_ADD_PRICE, session.get(userId).data);
    await bot.sendMessage(chatId, 'Step 3/7\n\n💵 Enter price (e.g. 14.09):', { reply_markup: adminBackKb() });
    return;
  }
  if (s === States.ADMIN_ADD_PRICE) {
    const price = parseFloat(text.replace('$', ''));
    if (isNaN(price) || price <= 0) {
      await bot.sendMessage(chatId, '❌ Enter a valid price, e.g. <code>14.09</code>', { parse_mode: 'HTML' });
      return;
    }
    session.update(userId, { price });
    session.set(userId, States.ADMIN_ADD_WARRANTY, session.get(userId).data);
    await bot.sendMessage(chatId, 'Step 4/7\n\n🛡 Enter warranty info:', { reply_markup: adminBackKb() });
    return;
  }
  if (s === States.ADMIN_ADD_WARRANTY) {
    session.update(userId, { warranty: text });
    session.set(userId, States.ADMIN_ADD_REQ_EMAIL, session.get(userId).data);
    await bot.sendMessage(
      chatId,
      'Step 5/7\n\n📧 <b>Does this product require customer email?</b>',
      { parse_mode: 'HTML', reply_markup: requiresEmailKb() }
    );
    return;
  }
  if (s === States.ADMIN_ADD_INSTRUCTION) {
    const instruction = text.toLowerCase() === 'skip' ? null : text;
    session.update(userId, { instruction });
    session.set(userId, States.ADMIN_ADD_IMAGE, session.get(userId).data);
    await bot.sendMessage(
      chatId,
      'Step 7/8\n\n🖼 Send a product image or type <code>skip</code>:',
      { parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }
  if (s === States.ADMIN_ADD_IMAGE) {
    if (text.toLowerCase() !== 'skip') {
      await bot.sendMessage(chatId, '❌ Send a photo or type <code>skip</code>.', { parse_mode: 'HTML' });
      return;
    }
    session.update(userId, { imageFileId: null });
    await askForInitialStock(bot, chatId, userId);
    return;
  }
  if (s === States.ADMIN_ADD_STOCK) {
    if (text.toLowerCase() === 'skip') {
      await finalizeProduct(bot, chatId, userId, []);
    } else {
      const lines = text.split('\n').filter((l) => l.trim());
      await finalizeProduct(bot, chatId, userId, lines);
    }
    return;
  }

  // ── Edit product field ────────────────────────────────────────────
  if (s === States.ADMIN_EDIT_VALUE) {
    const { editProductId, editField } = d;
    let value = text;

    if (editField === 'price') {
      value = parseFloat(text.replace('$', ''));
      if (isNaN(value)) { await bot.sendMessage(chatId, '❌ Invalid price.'); return; }
    } else if (['requires_email', 'is_active'].includes(editField)) {
      value = text === '1' ? 1 : 0;
    } else if (editField === 'stock_quantity') {
      value = parseInt(text, 10);
      if (isNaN(value) || value < 0) { await bot.sendMessage(chatId, '❌ Enter a valid non-negative number.'); return; }
    } else if (editField === 'sales_count') {
      value = parseInt(text, 10);
      if (isNaN(value) || value < 0) { await bot.sendMessage(chatId, '❌ Enter a valid non-negative number.'); return; }
    } else if (editField === 'bulk_min_qty') {
      value = parseInt(text, 10);
      if (isNaN(value) || value < 0) { await bot.sendMessage(chatId, '❌ Enter a valid non-negative integer. Use <code>0</code> to disable bulk discount.', { parse_mode: 'HTML' }); return; }
    } else if (editField === 'bulk_discount') {
      value = parseFloat(text.replace('%', ''));
      if (isNaN(value) || value < 0 || value > 100) { await bot.sendMessage(chatId, '❌ Enter a percentage between <b>0</b> and <b>100</b>. Use <code>0</code> to disable.', { parse_mode: 'HTML' }); return; }
    }

    // Price drop detection → send notification
    let priceDropNotif = false;
    if (editField === 'price') {
      const oldProduct = db.getProduct(editProductId);
      const oldPrice   = oldProduct ? oldProduct.price : null;
      if (oldPrice !== null && value < oldPrice) {
        priceDropNotif = true;
      }
    }

    // Allow clearing instruction or premium_emoji_id with 'clear' keyword
    if ((editField === 'instruction' || editField === 'premium_emoji_id') &&
        String(value).toLowerCase().trim() === 'clear') {
      value = null;
    }
    db.updateProduct(editProductId, editField, value);
    session.clear(userId);

    // Send price drop notification to channel/group
    if (priceDropNotif) {
      try {
        const updatedProduct = db.getProduct(editProductId);
        const botInfo = await bot.getMe().catch(() => ({ username: '' }));
        const dropText = buildPriceDropText(updatedProduct, botInfo.username);
        const kbPd = { inline_keyboard: [[{ text: '🛒 Buy now', url: `https://t.me/${botInfo.username}?start=p_${editProductId}` }]] };
        await autoPublishWithPhoto(bot, updatedProduct, dropText, kbPd);
        logger.info(`Price drop broadcast sent for product ${editProductId}`);
      } catch (e) {
        logger.warn(`Price drop notification failed: ${e.message}`);
      }
    }

    // Show success with back button to edit fields
    const { adminProductEditFieldsKb } = require('../utils/keyboard');
    await bot.sendMessage(
      chatId,
      `✅ <b>${editField}</b> updated successfully!${priceDropNotif ? '\n\n📢 Price drop notification sent to channel.' : ''}`,
      { parse_mode: 'HTML', reply_markup: adminProductEditFieldsKb(editProductId) }
    );
    return;
  }

  // ── Stock item bulk add (product_items) ─────────────────────────
  if (s === States.ADMIN_STOCK_DATA) {
    const productId = d.stockProductId;
    const product   = db.getProduct(productId);
    const prevStock = product?.stock_quantity || 0;

    const { valid } = items.validateLines(text);

    if (!valid.length) {
      await bot.sendMessage(chatId, '❌ No valid items found. Please check your format and try again.');
      return;
    }

    // Show CONFIRMATION instead of adding immediately
    // Save items in session for confirmation step
    session.set(userId, States.ADMIN_STOCK_CONFIRM, {
      stockProductId: productId,
      stockItems: valid,
      prevStock: prevStock,
    });

    // Preview first 3 items
    const preview = valid.slice(0, 3).map((v, i) => `${i + 1}. <code>${escapeHtml((v.raw || '').slice(0, 50))}</code>`).join('\n');
    const more = valid.length > 3 ? `\n... and ${valid.length - 3} more` : '';

    await bot.sendMessage(
      chatId,
      `⚠️ <b>Confirm Stock Addition</b>\n\n` +
      `📦 <b>Product:</b> ${escapeHtml(product.title)}\n` +
      `➕ <b>Items to add:</b> <b>${valid.length}</b>\n` +
      `📊 <b>Current stock:</b> ${prevStock}\n` +
      `📊 <b>New stock will be:</b> <b>${prevStock + valid.length}</b>\n\n` +
      `📋 <b>Preview:</b>\n${preview}${more}\n\n` +
      `Are you sure you want to add these ${valid.length} item(s)?`,
      { parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: `✅ Yes, add ${valid.length} items`, callback_data: 'admin_stock_confirm_yes' }],
          [{ text: '❌ Cancel', callback_data: `admin_edit_p_${productId}` }],
        ] } }
    );
    return;
  }

  // Continued — placeholder to keep regular flow disabled
  if (false) {
    const productId = d.stockProductId;
    const product   = db.getProduct(productId);
    const wasZero   = (product?.stock_quantity || 0) === 0;
    const prevStock = product?.stock_quantity || 0;
    const { valid } = { valid: [] };
    logger.info(`Admin ${userId} adding ${valid.length} stock items to product ${productId}`);
    const count   = items.insertItems(productId, valid);
    const newQty  = db.adjustStockQuantity(productId, count).after;
    session.clear(userId);

    await bot.sendMessage(
      chatId,
      `✅ <b>Stock Items Added Successfully!</b>\n\n` +
      `📦 <b>Product:</b> ${product.title}\n` +
      `➕ <b>Items added:</b> ${count}\n` +
      `📊 <b>Previous stock:</b> ${prevStock}\n` +
      `📊 <b>New stock:</b> ${newQty}`,
      { parse_mode: 'HTML', reply_markup: backToProductEditKb(productId) }
    );

    if (wasZero && newQty > 0) {
      const notified = await notifyBackInStockSubscribers(bot, productId);
      if (notified > 0) {
        await bot.sendMessage(chatId, `🔔 Notified <b>${notified}</b> waiting user(s) that stock is available again.`, { parse_mode: 'HTML' });
      }
    }

    // ── Pre-Order: ASK admin first before auto-delivering ──────────
    try {
      const pending = db.getReservedPreordersByProduct(productId);
      if (pending.length > 0) {
        const productLatest = db.getProduct(productId);
        await bot.sendMessage(
          chatId,
          `🔜 <b>Pre-Order Notice</b>\n\n` +
          `📦 Product: ${escapeHtml(productLatest.title)}\n` +
          `👥 Pending Pre-Orders: <b>${pending.length}</b>\n\n` +
          `Do you want to deliver these pre-orders now?\n\n` +
          `<i>⚠️ If you added wrong items by mistake, choose "No" to skip and fix the stock first.</i>`,
          { parse_mode: 'HTML', reply_markup: adminPreorderConfirmDeliverKb(productId, pending.length) }
        );
      }
    } catch (e) {
      logger.warn(`Pre-order notice error: ${e.message}`);
    }

    const notifEnabled = db.getSetting('stock_notifications_enabled', '1');
    if (notifEnabled === '1') {
      const fresh = db.getProduct(productId);
      const botUserSu = await bot.getMe().catch(() => ({ username: '' }));
      const kbSu = { inline_keyboard: [[{ text: '🛒 Buy now', url: `https://t.me/${botUserSu.username}?start=p_${fresh.id}` }]] };
      await autoPublishWithPhoto(bot, fresh, buildStockUpdateText(fresh, count), kbSu);
    }
    return;
  }

  // ── Add to stock_quantity (numeric) ──────────────────────────────
  if (s === States.ADMIN_STOCK_ADD_QTY) {
    const n = parseInt(text, 10);
    if (isNaN(n) || n < 1) {
      await bot.sendMessage(chatId, '❌ Enter a positive number.');
      return;
    }
    const productId = d.stockProductId;
    const wasZero   = (db.getProduct(productId)?.stock_quantity || 0) === 0;
    const result    = db.adjustStockQuantity(productId, n);
    const product   = db.getProduct(productId);
    session.clear(userId);

    await bot.sendMessage(
      chatId,
      `✅ <b>Quantity Updated!</b>\n\n📦 ${product.title}\n` +
      `➕ Added: ${n}\n📊 New stock: <b>${result.after}</b>`,
      { parse_mode: 'HTML', reply_markup: adminBackKb() }
    );

    // Fire back-in-stock notifications if was 0 before
    if (wasZero && result.after > 0) {
      const notified = await notifyBackInStockSubscribers(bot, productId);
      if (notified > 0) {
        await bot.sendMessage(chatId, `🔔 Notified <b>${notified}</b> waiting user(s).`, { parse_mode: 'HTML' });
      }
    }

    // Auto-publish stock update to channel + group
    const notifEnabled = db.getSetting('stock_notifications_enabled', '1');
    if (notifEnabled === '1') {
      const botUserSu2 = await bot.getMe().catch(() => ({ username: '' }));
      const kbSu2 = { inline_keyboard: [[{ text: '🛒 Buy now', url: `https://t.me/${botUserSu2.username}?start=p_${product.id}` }]] };
      await autoPublishWithPhoto(bot, product, buildStockUpdateText(product, n), kbSu2);
    }
    return;
  }

  // ── Remove from stock_quantity ───────────────────────────────────
  if (s === States.ADMIN_STOCK_REMOVE_QTY) {
    const n = parseInt(text, 10);
    if (isNaN(n) || n < 1) {
      await bot.sendMessage(chatId, '❌ Enter a positive number.');
      return;
    }
    const productId = d.stockProductId;
    const before    = db.getProduct(productId)?.stock_quantity || 0;
    const result    = db.adjustStockQuantity(productId, -n);
    session.clear(userId);
    await bot.sendMessage(
      chatId,
      `✅ <b>Stock Updated Successfully!</b>\n\n` +
      `📦 ${db.getProduct(productId)?.title}\n` +
      `➖ Removed: ${n}\n` +
      `📊 Previous stock: ${before}\n` +
      `📊 New stock: <b>${result.after}</b>`,
      { parse_mode: 'HTML', reply_markup: backToProductEditKb(productId) }
    );
    return;
  }

  // ── Set stock_quantity manually ───────────────────────────────────
  if (s === States.ADMIN_STOCK_SET_QTY) {
    const n = parseInt(text, 10);
    if (isNaN(n) || n < 0) {
      await bot.sendMessage(chatId, '❌ Enter a valid non-negative number.');
      return;
    }
    const productId = d.stockProductId;
    const wasZero   = (db.getProduct(productId)?.stock_quantity || 0) === 0;
    const newQty    = db.setStockQuantity(productId, n);
    const product   = db.getProduct(productId);
    session.clear(userId);

    await bot.sendMessage(
      chatId,
      `✅ <b>Stock Set!</b>\n\n📦 ${product.title}\n📊 Stock quantity: <b>${newQty}</b>`,
      { parse_mode: 'HTML', reply_markup: backToProductEditKb(productId) }
    );

    if (wasZero && newQty > 0) {
      const notified = await notifyBackInStockSubscribers(bot, productId);
      if (notified > 0) {
        await bot.sendMessage(chatId, `🔔 Notified <b>${notified}</b> waiting user(s).`, { parse_mode: 'HTML' });
      }
    }
    return;
  }

  // ── Set sales_count ───────────────────────────────────────────────
  if (s === States.ADMIN_SALES_COUNT_SET) {
    const n = parseInt(text, 10);
    if (isNaN(n) || n < 0) {
      await bot.sendMessage(chatId, '❌ Enter a valid non-negative number.');
      return;
    }
    db.setSalesCount(d.editProductId, n);
    session.clear(userId);
    await bot.sendMessage(
      chatId,
      `✅ Sales count updated to <b>${n}</b>.`,
      { parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }

  // ── Broadcast ─────────────────────────────────────────────────────
  if (s === States.ADMIN_BROADCAST_MSG) {
    session.set(userId, States.ADMIN_BROADCAST_CONFIRM, { broadcastText: msg.html || text });
    const allUsers = db.getAllUsers();
    await bot.sendMessage(
      chatId,
      `📣 <b>Broadcast Preview</b>\n\nWill send to <b>${allUsers.length}</b> users:\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n${text}\n━━━━━━━━━━━━━━━━━━━━\n\nConfirm?`,
      { parse_mode: 'HTML', reply_markup: adminConfirmKb('admin_confirm_broadcast', 'admin_broadcast') }
    );
    return;
  }

  // ── Support reply ─────────────────────────────────────────────────
  if (s === States.ADMIN_REPLY_TICKET) {
    const { replyTicketId } = d;
    const ticket = db.getTicket(replyTicketId);
    db.replyTicket(replyTicketId, text);
    session.clear(userId);

    let notified = false;
    if (ticket) {
      try {
        await bot.sendMessage(
          ticket.user_id,
          `💬 <b>Support Reply</b>\n\nRegarding ticket #${replyTicketId}:\n\n${text}`,
          { parse_mode: 'HTML' }
        );
        notified = true;
      } catch { /* user may have blocked */ }
    }
    await bot.sendMessage(
      chatId,
      `✅ Reply sent!${notified ? '' : '\n⚠️ Could not notify user (may have blocked bot).'}`,
      { reply_markup: adminBackKb() }
    );
    return;
  }

  // ── Settings value ────────────────────────────────────────────────
  if (s === States.ADMIN_SETTING_VALUE) {
    db.setSetting(d.settingKey, text);
    session.clear(userId);
    await bot.sendMessage(chatId, `✅ Setting <b>${d.settingKey}</b> → <code>${text}</code>`, {
      parse_mode: 'HTML', reply_markup: adminBackKb(),
    });
    return;
  }

  // ── Announcement ──────────────────────────────────────────────────
  if (s === States.ADMIN_ANN_MSG) {
    session.set(userId, States.ADMIN_ANN_BUTTON_ASK, { annText: text });
    await bot.sendMessage(
      chatId,
      `📢 <b>Preview:</b>\n\n${text}\n\nWould you like to add a button?`,
      { parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: '🛒 Add Buy Product Button', callback_data: 'ann_btn_product' }],
          [{ text: '⏭ Skip (no button)', callback_data: 'ann_btn_skip' }],
        ] } }
    );
    return;
  }

  // Admin types button text for product button: "TEXT|PRODUCT_ID"
  if (s === States.ADMIN_ANN_BUTTON_TEXT) {
    const parts = text.split('|').map(p => p.trim());
    if (parts.length < 2) {
      await bot.sendMessage(chatId, '❌ Format: <code>Button Text|PRODUCT_ID</code>\n\nExample: <code>🛒 Buy Now|5</code>', { parse_mode: 'HTML' });
      return;
    }
    const [btnText, prodIdStr] = parts;
    const prodId = parseInt(prodIdStr, 10);
    if (!btnText || !prodId) {
      await bot.sendMessage(chatId, '❌ Invalid format.');
      return;
    }
    const product = db.getProduct(prodId);
    if (!product) {
      await bot.sendMessage(chatId, '❌ Product not found.');
      return;
    }
    const sessData = session.get(userId).data;
    session.set(userId, States.ADMIN_ANN_TARGET, {
      annText: sessData.annText,
      annButton: { text: btnText, product_id: prodId },
    });
    await bot.sendMessage(chatId,
      `✅ Button set: <b>${escapeHtml(btnText)}</b> → ${escapeHtml(product.title)}\n\nWhere to send?`,
      { parse_mode: 'HTML', reply_markup: announcementTargetKb() }
    );
    return;
  }

  // ── Manual balance: step 1 — collect target user ID or @username ──
  if (s === States.ADMIN_BALANCE_USER_ID) {
    const input = text.trim();
    let target = null;

    if (input.startsWith('@')) {
      // Lookup by username
      target = db.getUserByUsername(input.slice(1));
    } else {
      const targetId = parseInt(input, 10);
      if (!isNaN(targetId) && targetId > 0) {
        target = db.getUser(targetId);
      }
    }

    if (!target) {
      await bot.sendMessage(
        chatId,
        `❌ User <code>${input}</code> not found.\n\nEnter a valid Telegram ID or <code>@username</code>.\nThe user must have started the bot at least once.`,
        { parse_mode: 'HTML', reply_markup: adminBackKb() }
      );
      return;
    }

    const targetId = target.telegram_id;
    const op = d.balanceOp === 'remove' ? 'remove' : 'add';
    const nextState = op === 'remove'
      ? States.ADMIN_BALANCE_AMOUNT_REMOVE
      : States.ADMIN_BALANCE_AMOUNT_ADD;
    session.set(userId, nextState, { balanceOp: op, balanceTargetId: targetId });

    const name = target.username ? `@${target.username}` : (target.first_name || `User ${targetId}`);
    const prompt = op === 'remove'
      ? '➖ <b>Remove User Balance</b>\n\n'
      : '➕ <b>Add User Balance</b>\n\n';
    await bot.sendMessage(
      chatId,
      prompt +
      `👤 Target: <b>${name}</b> (<code>${targetId}</code>)\n` +
      `💰 Current balance: <b>${formatPrice(target.balance || 0)}</b>\n\n` +
      `Send the <b>amount</b> to ${op}:`,
      { parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }

  // ── Manual balance: step 2 — apply amount ────────────────────────
  if (s === States.ADMIN_BALANCE_AMOUNT_ADD || s === States.ADMIN_BALANCE_AMOUNT_REMOVE) {
    const op       = s === States.ADMIN_BALANCE_AMOUNT_REMOVE ? 'remove' : 'add';
    const targetId = d.balanceTargetId;
    const amount   = parseFloat((text || '').replace('$', '').replace(',', '.'));

    if (isNaN(amount) || amount <= 0) {
      await bot.sendMessage(chatId, '❌ Enter a valid positive amount. Example: <code>10.00</code>', { parse_mode: 'HTML' });
      return;
    }

    const target = db.getUser(targetId);
    if (!target) {
      await bot.sendMessage(chatId, '❌ Target user no longer exists.', { reply_markup: adminBackKb() });
      session.clear(userId);
      return;
    }

    const currentBalance = Number(target.balance || 0);
    if (op === 'remove' && amount > currentBalance + 1e-9) {
      await bot.sendMessage(
        chatId,
        `❌ Cannot remove <b>${formatPrice(amount)}</b> — user only has <b>${formatPrice(currentBalance)}</b>.`,
        { parse_mode: 'HTML' }
      );
      return;
    }

    const delta = op === 'remove' ? -amount : amount;
    db.updateBalance(targetId, delta);
    db.addTransaction({
      userId:      targetId,
      type:        op === 'remove' ? 'admin_debit' : 'admin_credit',
      amount:      delta,
      description: op === 'remove'
        ? `Admin balance removal (by admin ${userId})`
        : `Admin balance credit (by admin ${userId})`,
      refId:       null,
      orderId:     null,
    });

    const updated = db.getUser(targetId);
    const newBalance = Number(updated?.balance || 0);
    const name = target.username ? `@${target.username}` : (target.first_name || `User ${targetId}`);

    session.clear(userId);

    // Confirm to admin
    await bot.sendMessage(
      chatId,
      `✅ <b>Balance ${op === 'remove' ? 'Removed' : 'Added'}!</b>\n\n` +
      `👤 ${name} (<code>${targetId}</code>)\n` +
      `${op === 'remove' ? '➖' : '➕'} ${formatPrice(amount)}\n` +
      `💰 New balance: <b>${formatPrice(newBalance)}</b>`,
      { parse_mode: 'HTML', reply_markup: adminBackKb() }
    );

    // Notify the user
    try {
      if (op === 'remove') {
        await bot.sendMessage(
          targetId,
          `⚠️ <b>Your wallet was adjusted by admin.</b>\n\n` +
          `Amount: <b>-${formatPrice(amount)}</b>\n` +
          `New Balance: <b>${formatPrice(newBalance)}</b>\n\n` +
          `Contact support if you have questions.`,
          { parse_mode: 'HTML' }
        );
      } else {
        await bot.sendMessage(
          targetId,
          `✅ <b>Your wallet has been credited by admin.</b>\n\n` +
          `Amount: <b>${formatPrice(amount)}</b>\n` +
          `New Balance: <b>${formatPrice(newBalance)}</b>`,
          { parse_mode: 'HTML' }
        );
      }
    } catch (e) {
      logger.warn(`Could not notify user ${targetId} about balance change: ${e.message}`);
    }
    return;
  }

  // ── User Search (text input) ──────────────────────────────────────
  if (s === States.ADMIN_USER_SEARCH) {
    const query = String(text).trim().replace(/^@/, '');
    if (!query) {
      await bot.sendMessage(chatId, '❌ Enter a search term.');
      return;
    }
    const results = db.searchUsers(query);
    session.clear(userId);

    if (!results.length) {
      await bot.sendMessage(
        chatId,
        `🔍 No users found matching "<b>${escapeHtml(query)}</b>".`,
        { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '🔙 Back to Users', callback_data: 'admin_users' }]] } }
      );
      return;
    }

    const rows = results.slice(0, 15).map((u) => {
      const name = u.username || u.first_name || `User ${u.telegram_id}`;
      const banned = u.is_banned ? '🚫 ' : '';
      return [{ text: `${banned}${name} — $${Number(u.balance).toFixed(2)}`, callback_data: `admin_user_${u.telegram_id}` }];
    });
    rows.push([{ text: '🔍 New Search', callback_data: 'admin_user_search' }]);
    rows.push([{ text: '🔙 All Users', callback_data: 'admin_users' }]);

    await bot.sendMessage(
      chatId,
      `🔍 <b>Found ${results.length} user(s)</b> matching "<b>${escapeHtml(query)}</b>"`,
      { parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } }
    );
    return;
  }

  // ── Edit Broadcast Interval ──────────────────────────────────────
  if (s === States.ADMIN_VIP_INTERVAL) {
    const minutes = parseInt(text.replace(/[^\d]/g, ''), 10);
    if (isNaN(minutes) || minutes < 5 || minutes > 1440) {
      await bot.sendMessage(chatId, '❌ Please enter a valid number between 5 and 1440 minutes.');
      return;
    }
    db.setSetting('vip_broadcast_interval_min', String(minutes));
    session.clear(userId);
    if (typeof global._scheduleVipBroadcast === 'function') {
      global._scheduleVipBroadcast();
    }
    await bot.sendMessage(chatId,
      `✅ <b>Interval Updated</b>\n\nVIP broadcast will now run every <b>${minutes} minute(s)</b>.`,
      { parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 VIP Panel', callback_data: 'admin_vip_toggle' }]] } }
    );
    return;
  }

  // ── Admin Custom Refund Amount ───────────────────────────────────
  if (s === States.ADMIN_REFUND_AMOUNT) {
    const amount = parseFloat(text.replace(',', '.'));
    if (isNaN(amount) || amount <= 0) {
      await bot.sendMessage(chatId, '❌ Please enter a valid amount.');
      return;
    }
    const r = db.getRefundRequestById(d.refundId);
    if (!r) { await bot.sendMessage(chatId, '❌ Refund not found.'); session.clear(userId); return; }
    if (amount > Number(r.total_price)) {
      await bot.sendMessage(chatId, `❌ Amount cannot exceed order total (${formatPrice(r.total_price)}).`);
      return;
    }
    session.clear(userId);
    const sent = await bot.sendMessage(chatId, '⏳ Processing...');
    await processRefundApproval(bot, chatId, sent.message_id, r, amount);
    return;
  }

  // ── Edit VIP Limit ────────────────────────────────────────────────
  if (s === States.ADMIN_VIP_LIMIT) {
    const num = parseInt(text.replace(/[,. ]/g, ''), 10);
    if (isNaN(num) || num < 1 || num > 10000000) {
      await bot.sendMessage(chatId, '❌ Please enter a valid number (1 to 10,000,000).');
      return;
    }
    db.setSetting('vip_limit', String(num));
    session.clear(userId);
    await bot.sendMessage(chatId,
      `✅ <b>VIP Limit Updated</b>\n\nNew limit: <b>${num.toLocaleString()}</b>`,
      { parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 VIP Panel', callback_data: 'admin_vip_toggle' }]] } }
    );
    return;
  }

  // ── Clear VIP Image ───────────────────────────────────────────────
  if (s === States.ADMIN_VIP_IMAGE) {
    if (text.toLowerCase().trim() === 'clear') {
      db.setSetting('vip_image_file_id', '');
      session.clear(userId);
      await bot.sendMessage(chatId, '✅ VIP image cleared.', {
        reply_markup: { inline_keyboard: [[{ text: '🔙 VIP Panel', callback_data: 'admin_vip_toggle' }]] }
      });
    } else {
      await bot.sendMessage(chatId, 'ℹ️ Send a photo or type <code>clear</code> to remove.', { parse_mode: 'HTML' });
    }
    return;
  }

  // ── Edit Maintenance Message ──────────────────────────────────────
  if (s === States.ADMIN_MAINTENANCE_MSG) {
    if (text.length > 500) {
      await bot.sendMessage(chatId, '❌ Message too long (max 500 chars).');
      return;
    }
    db.setSetting('maintenance_message', text);
    session.clear(userId);
    await bot.sendMessage(chatId,
      `✅ <b>Maintenance message updated.</b>\n\n` +
      `Customers will now see:\n<i>${escapeHtml(text)}</i>`,
      { parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Maintenance Panel', callback_data: 'admin_maintenance' }]] } }
    );
    return;
  }

  // ── Add Emoji to Library ──────────────────────────────────────────
  if (s === States.ADMIN_EMOJI_ADD) {
    const parts = text.split('|').map(p => p.trim());
    if (parts.length < 2 || parts.length > 3) {
      await bot.sendMessage(chatId, '❌ Invalid format. Use: <code>name|EMOJI_ID|fallback</code>', { parse_mode: 'HTML' });
      return;
    }
    const [name, emojiId, fallback = '🎁'] = parts;
    if (!name || !emojiId || !/^\d+$/.test(emojiId)) {
      await bot.sendMessage(chatId, '❌ Name and numeric EMOJI_ID are required.');
      return;
    }
    if (name.length > 50) {
      await bot.sendMessage(chatId, '❌ Name too long (max 50 chars).');
      return;
    }

    const result = db.addEmoji(name.toLowerCase().replace(/\s+/g, '_'), emojiId, fallback);
    session.clear(userId);

    if (!result) {
      await bot.sendMessage(chatId, '❌ Name already used. Try a different one.');
      return;
    }

    await bot.sendMessage(
      chatId,
      `✅ <b>Emoji added!</b>\n\n` +
      `<b>Name:</b> ${escapeHtml(name)}\n` +
      `Preview: <tg-emoji emoji-id="${emojiId}">${fallback}</tg-emoji>\n\n` +
      `Use this anywhere:\n` +
      `<code>[emoji:${emojiId}]${fallback}</code>`,
      { parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Library', callback_data: 'admin_emojis' }]] } }
    );
    return;
  }

  // ── Send Pre-Order content manually ───────────────────────────────
  if (s === States.ADMIN_PRE_SEND_CONTENT) {
    const { sendPreId } = d;
    logger.info(`[PREORDER SEND] Admin ${userId} sending content for preorder #${sendPreId}`);
    const pr = db.getPreorderById(sendPreId);
    if (!pr) {
      await bot.sendMessage(chatId, `❌ Pre-order #${sendPreId} not found in DB.`);
      session.clear(userId);
      return;
    }
    if (pr.status !== 'reserved') {
      await bot.sendMessage(chatId, `❌ Pre-order #${sendPreId} already ${pr.status}.`);
      session.clear(userId);
      return;
    }
    const product = db.getProduct(pr.product_id);
    const contentToSend = (text || '').trim();
    if (!contentToSend) {
      await bot.sendMessage(chatId, '❌ Content cannot be empty.');
      return;
    }

    logger.info(`[PREORDER SEND] Sending content to user ${pr.user_id}, length=${contentToSend.length}`);

    // Format date
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr =
      pad(now.getDate()) + '/' + pad(now.getMonth() + 1) + '/' + now.getFullYear() +
      ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());

    const instr = (product && product.instruction)
      ? `\n━━━━━━━━━━━━━━━━━━━━\n📌 <b>Instructions:</b>\n${escapeHtml(product.instruction)}\n` : '';

    // Build message — keep customer content as code block (safer with HTML)
    const userMsg =
      `🎉 <b>Your Pre-Order is Ready!</b>\n\n` +
      `📦 <b>Order:</b> ${escapeHtml(product?.title || '')}\n` +
      `🔢 <b>Quantity:</b> ${pr.quantity}\n` +
      (pr.email ? `📧 ${escapeHtml(pr.email)}\n` : '') +
      `💵 ${formatPrice(pr.total_paid)}\n` +
      `📅 Delivered: ${dateStr}\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🎁 <b>Your Product(s):</b>\n\n` +
      `<code>${escapeHtml(contentToSend)}</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━${instr}\n` +
      `✨ Thank you for your patience!`;

    let sentOk = false;
    try {
      await bot.sendMessage(pr.user_id, userMsg, { parse_mode: 'HTML' });
      sentOk = true;
      logger.info(`[PREORDER SEND] ✅ Sent successfully to ${pr.user_id}`);
    } catch (err) {
      logger.error(`[PREORDER SEND ERROR] ${err.message} | trying without HTML...`);
      try {
        const plainMsg = userMsg.replace(/<\/?[^>]+>/g, '');
        await bot.sendMessage(pr.user_id, plainMsg);
        sentOk = true;
        logger.info(`[PREORDER SEND] ✅ Sent in plain mode`);
      } catch (err2) {
        logger.error(`[PREORDER SEND FATAL] ${err2.message}`);
      }
    }

    if (sentOk) {
      db.markPreorderDelivered(sendPreId, contentToSend);
      session.clear(userId);
      await bot.sendMessage(
        chatId,
        `✅ <b>Pre-Order #${sendPreId} Sent!</b>\n\nDelivered to <code>${pr.user_id}</code>.`,
        { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '🔙 Pre-Orders', callback_data: 'admin_preorders_list' }]] } }
      );
    } else {
      session.clear(userId);
      await bot.sendMessage(
        chatId,
        `⚠️ <b>Failed to send to user.</b>\n\nThe user (<code>${pr.user_id}</code>) may have blocked the bot or never started it.\n\nPre-order NOT marked as delivered. Try again or refund.`,
        { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '🔙 Pre-Orders', callback_data: 'admin_preorders_list' }]] } }
      );
    }
    return;
  }

  // ── Set Pre-Order Max Quantity ────────────────────────────────────
  if (s === States.ADMIN_PRE_SET_MAX) {
    const max = parseInt(text, 10);
    if (isNaN(max) || max < 0) {
      await bot.sendMessage(chatId, '❌ Enter a valid non-negative number.');
      return;
    }
    const { preProductId } = d;
    db.updateProduct(preProductId, 'preorder_max', max);
    session.clear(userId);
    const product = db.getProduct(preProductId);
    await bot.sendMessage(
      chatId,
      `✅ Max set to <b>${max}</b>.\n\n` +
      `⚙️ <b>Pre-Order: ${product.title}</b>\n` +
      `Status: ${product.preorder_enabled ? '✅ ENABLED' : '⚪ Disabled'}\n` +
      `Max: <b>${product.preorder_max}</b> | Reserved: <b>${product.preorder_count}</b>`,
      { parse_mode: 'HTML', reply_markup: adminPreorderSetupKb(preProductId, !!product.preorder_enabled) }
    );
    return;
  }

  // ── Set Display Order with smart auto-shift ───────────────────────
  if (s === States.ADMIN_SET_ORDER) {
    const newPos = parseInt(text, 10);
    if (isNaN(newPos) || newPos < 1) {
      await bot.sendMessage(chatId, '❌ Enter a valid positive number (e.g. 1, 2, 3).');
      return;
    }
    const { setOrderProductId } = d;

    // Step 1: get all products sorted by current display_order
    const all = db.getAllProductsForSorting();
    const total = all.length;
    const targetPos = Math.min(newPos, total); // clamp

    // Step 2: filter out the moving product and insert at targetPos - 1
    const moving = all.find((p) => p.id === setOrderProductId);
    const others = all.filter((p) => p.id !== setOrderProductId);
    others.splice(targetPos - 1, 0, moving);

    // Step 3: renumber everyone 1..N
    others.forEach((p, idx) => db.setDisplayOrder(p.id, idx + 1));

    session.clear(userId);
    const products = db.getAllProductsForSorting();
    await bot.sendMessage(
      chatId,
      `✅ <b>${moving.title}</b> moved to position <b>#${targetPos}</b>.\n` +
      `All other products auto-shifted.\n\n` +
      `↕️ <b>Sort Products</b> updated:`,
      { parse_mode: 'HTML', reply_markup: adminSortProductsKb(products) }
    );
    return;
  }

  // ── Refund flow ───────────────────────────────────────────────────
  if (s === States.ADMIN_REFUND_ORDER_ID) {
    const orderId = parseInt(text, 10);
    if (isNaN(orderId)) {
      await bot.sendMessage(chatId, '❌ Enter a valid Order ID (number only).');
      return;
    }
    const order = db.getOrder(orderId);
    if (!order) {
      await bot.sendMessage(chatId, `❌ Order #${orderId} not found.`, { reply_markup: adminBackKb() });
      session.clear(userId);
      return;
    }
    if (order.status !== 'delivered') {
      await bot.sendMessage(chatId, `❌ Order #${orderId} is not delivered (status: ${order.status}).`, { reply_markup: adminBackKb() });
      session.clear(userId);
      return;
    }
    const existing = db.getRefundByOrderId(orderId);
    if (existing) {
      await bot.sendMessage(chatId, `❌ Order #${orderId} was already refunded ($${existing.refund_amount.toFixed(2)}).`, { reply_markup: adminBackKb() });
      session.clear(userId);
      return;
    }
    session.set(userId, States.ADMIN_REFUND_END_DATE, { refundOrderId: orderId, order });
    await bot.sendMessage(
      chatId,
      `📋 <b>Order #${orderId} Found</b>\n\n` +
      `👤 User: <code>${order.user_id}</code>\n` +
      `📦 Product: ${order.product_title}\n` +
      `💵 Price: ${formatPrice(order.total_price)}\n` +
      `📅 Purchased: ${(order.created_at || '').slice(0, 16)}\n\n` +
      `📅 <b>Step 2:</b> Enter the subscription end date:\n` +
      `Format: <code>YYYY-MM-DD</code> (e.g. 2025-06-15)`,
      { parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }

  if (s === States.ADMIN_REFUND_END_DATE) {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(text.trim())) {
      await bot.sendMessage(chatId, '❌ Invalid format. Use <code>YYYY-MM-DD</code> (e.g. 2025-06-15)', { parse_mode: 'HTML' });
      return;
    }
    const endDate = new Date(text.trim());
    if (isNaN(endDate.getTime())) {
      await bot.sendMessage(chatId, '❌ Invalid date. Try again.');
      return;
    }
    session.update(userId, { refundEndDate: text.trim() });
    session.set(userId, States.ADMIN_REFUND_WARRANTY, session.get(userId).data);
    await bot.sendMessage(
      chatId,
      `✅ End date set: <b>${text.trim()}</b>\n\n` +
      `🛡 <b>Step 3:</b> Enter the <b>total warranty days</b>:\n` +
      `Example: <code>30</code>`,
      { parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }

  if (s === States.ADMIN_REFUND_WARRANTY) {
    const warrantyDays = parseInt(text, 10);
    if (isNaN(warrantyDays) || warrantyDays < 1) {
      await bot.sendMessage(chatId, '❌ Enter a valid number of days (e.g. 30).');
      return;
    }
    const { refundOrderId, order, refundEndDate } = d;
    const today   = new Date(); today.setHours(0, 0, 0, 0);
    const endDate = new Date(refundEndDate); endDate.setHours(0, 0, 0, 0);
    const msPerDay      = 24 * 60 * 60 * 1000;
    const daysRemaining = Math.max(0, Math.round((endDate - today) / msPerDay));
    const refundAmount  = parseFloat(((daysRemaining / warrantyDays) * order.total_price).toFixed(2));
    session.update(userId, { warrantyDays, daysRemaining, refundAmount });
    await bot.sendMessage(
      chatId,
      `💸 <b>Refund Calculation</b>\n\n` +
      `📦 Order #${refundOrderId}\n` +
      `🛒 ${order.product_title}\n` +
      `💵 Original: ${formatPrice(order.total_price)}\n` +
      `🛡 Warranty Days: ${warrantyDays}\n` +
      `📅 End Date: ${refundEndDate}\n` +
      `⏳ Days Remaining: <b>${daysRemaining}</b>\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💰 Refund: <b>${formatPrice(refundAmount)}</b>\n` +
      `Formula: (${daysRemaining} ÷ ${warrantyDays}) × ${formatPrice(order.total_price)}\n\n` +
      `Confirm to credit user's wallet?`,
      { parse_mode: 'HTML', reply_markup: adminRefundConfirmKb(refundOrderId) }
    );
    return;
  }
}

// ── Photo handler ─────────────────────────────────────────────────────────────

async function handleAdminPhoto(bot, msg) {
  if (!isAdmin(msg.from.id)) return;

  const userId = msg.from.id;
  const chatId = msg.chat.id;
  const sess   = session.get(userId);

  if (sess.state === States.ADMIN_ADD_IMAGE) {
    const fileId = msg.photo[msg.photo.length - 1].file_id;
    session.update(userId, { imageFileId: fileId });
    await askForInitialStock(bot, chatId, userId);
  } else if (sess.state === States.ADMIN_VIP_IMAGE) {
    const fileId = msg.photo[msg.photo.length - 1].file_id;
    db.setSetting('vip_image_file_id', fileId);
    session.clear(userId);
    await bot.sendMessage(chatId, '✅ VIP image saved.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 VIP Panel', callback_data: 'admin_vip_toggle' }]] }
    });
    return;
  } else if (sess.state === States.ADMIN_EDIT_VALUE && sess.data.editField === 'image_file_id') {
    const fileId = msg.photo[msg.photo.length - 1].file_id;
    db.updateProduct(sess.data.editProductId, 'image_file_id', fileId);
    session.clear(userId);
    await bot.sendMessage(chatId, '✅ Image updated!', { reply_markup: adminBackKb() });
  }
}

// ── Internal helpers ──────────────────────────────────────────────────────────

async function askForInitialStock(bot, chatId, userId) {
  session.set(userId, States.ADMIN_ADD_STOCK, session.get(userId).data);
  await bot.sendMessage(
    chatId,
    '📦 <b>Add initial stock</b> (one item per line):\n\n' +
    '<code>email1@example.com:password1\nemail2@example.com:password2</code>\n\n' +
    'Or type <code>skip</code>.',
    { parse_mode: 'HTML', reply_markup: adminBackKb() }
  );
}

async function finalizeProduct(bot, chatId, userId, stockLines) {
  const d = session.get(userId).data;

  let stockAdded = 0;
  const productId = db.insertProduct({
    title:         d.title,
    description:   d.description,
    warranty:      d.warranty,
    price:         d.price,
    requiresEmail: d.requiresEmail ?? 1,
    imageFileId:   d.imageFileId || null,
    stockQuantity: 0,
    salesCount:    0,
  });

  // Save instruction if provided
  if (d.instruction) {
    db.updateProduct(productId, 'instruction', d.instruction);
  }

  if (stockLines.length > 0) {
    const { valid } = items.validateLines(stockLines.join('#'));
    if (valid.length > 0) {
      stockAdded = items.insertItems(productId, valid);
      db.setStockQuantity(productId, stockAdded);
    }
  }

  session.clear(userId);

  await bot.sendMessage(
    chatId,
    `✅ <b>Product Created!</b>\n\n🆔 ID: ${productId}\n📦 ${d.title}\n💵 ${formatPrice(d.price)}\n` +
    `📧 Email required: ${d.requiresEmail ? 'Yes' : 'No'}\n📦 Stock: ${stockAdded} items`,
    { parse_mode: 'HTML', reply_markup: adminBackKb() }
  );

  const notifEnabled = db.getSetting('product_notifications_enabled', '1');
  if (notifEnabled === '1' && stockAdded > 0) {
    const fresh = db.getProduct(productId);
    const botUserNp = await bot.getMe().catch(() => ({ username: '' }));
    const kbNp = { inline_keyboard: [[{ text: '🛒 Buy now', url: `https://t.me/${botUserNp.username}?start=p_${fresh.id}` }]] };
    await autoPublishWithPhoto(bot, fresh, buildNewProductText(fresh), kbNp);
  }
}

// ── Callback handler ──────────────────────────────────────────────────────────

async function handleAdminCallback(bot, query) {
  // ── Security: hard gate on every admin callback ───────────────────
  if (!isAdmin(query.from.id)) {
    await rejectNonAdmin(bot, query.id);
    return;
  }

  const data   = query.data || '';
  const userId = query.from.id;
  const chatId = query.message.chat.id;
  const msgId  = query.message.message_id;
  const answer = (text = '') => bot.answerCallbackQuery(query.id, { text }).catch(() => {});

  await answer();

  // ── Requires-email step ───────────────────────────────────────────
  if (data === 'req_email_yes' || data === 'req_email_no') {
    session.update(userId, { requiresEmail: data === 'req_email_yes' ? 1 : 0 });
    session.set(userId, States.ADMIN_ADD_INSTRUCTION, session.get(userId).data);
    await bot.editMessageText(
      'Step 6/8\n\n📋 <b>Enter the Instruction for this product</b>\n' +
      '(Shown to the customer after purchase. Type <code>skip</code> to leave empty.)',
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }

  // ── Product lists ─────────────────────────────────────────────────
  if (data === 'admin_edit_product') {
    const products = db.getAllActiveProducts();
    await bot.editMessageText('✏️ <b>Select product to edit:</b>', {
      chat_id: chatId, message_id: msgId,
      parse_mode: 'HTML', reply_markup: adminProductsKb(products, 'edit'),
    });
    return;
  }
  if (data === 'admin_delete_product') {
    const products = db.getAllActiveProducts();
    await bot.editMessageText('🗑 <b>Select product to delete:</b>', {
      chat_id: chatId, message_id: msgId,
      parse_mode: 'HTML', reply_markup: adminProductsKb(products, 'delete'),
    });
    return;
  }

  // ── Edit product — select ─────────────────────────────────────────
  if (/^admin_edit_p_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product   = db.getProduct(productId);
    const stockQty  = product?.stock_quantity || 0;
    const statusLine = stockQty === 0 ? '❌ <b>OUT OF STOCK</b>' : '✅ <b>IN STOCK</b>';
    const bulkInfo  = (product?.bulk_min_qty > 0 && product?.bulk_discount > 0)
      ? `🎁 <b>Bulk:</b> ${product.bulk_min_qty}+ → ${product.bulk_discount}% off\n`
      : `🎁 <b>Bulk:</b> Disabled\n`;
    await bot.editMessageText(
      `✏️ <b>Edit Product:</b> ${product?.title}\n\n` +
      `📦 <b>Stock qty:</b> ${stockQty}   📈 <b>Sales:</b> ${product?.sales_count || 0}\n` +
      bulkInfo +
      `${statusLine}\n\n` +
      `Select a field to edit or manage stock:`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminProductEditFieldsKb(productId) }
    );
    return;
  }

  // ── Edit product — field selected ─────────────────────────────────
  if (/^admin_edit_field_\d+_/.test(data)) {
    const parts     = data.split('_');
    const field     = parts.slice(4).join('_');
    const productId = parseInt(parts[3], 10);

    const prompts = {
      title:          'Enter new title:',
      description:    'Enter new description:',
      price:          'Enter new price (e.g. 14.09):',
      cost_price:     'Enter the cost price (what YOU paid per unit, e.g. 5.50).\nThis is used to calculate net profit.',
      premium_emoji_id: '💎 Enter the Premium Emoji ID.\n\n' +
        '🔍 How to get one:\n' +
        '1. Open @emojiidbot or @stickerinfoBot in Telegram\n' +
        '2. Send a premium emoji\n' +
        '3. Copy the numeric ID (e.g. 5368324170671202286)\n\n' +
        'Type <code>clear</code> to remove the premium emoji.',
      warranty:       'Enter new warranty:',
      instruction:    'Enter new instruction (shown to customer after purchase).\nType <code>clear</code> to remove it.',
      requires_email: 'Type <code>1</code> for Yes, <code>0</code> for No:',
      is_active:      'Type <code>1</code> to activate, <code>0</code> to deactivate:',
      stock_quantity: 'Enter new stock quantity (e.g. 50):',
      sales_count:    'Enter new sales count (e.g. 100):',
      bulk_min_qty:   '📦 Enter minimum quantity to trigger bulk discount (e.g. <code>10</code>).\nUse <code>0</code> to disable.',
      bulk_discount:  '💸 Enter discount percentage (e.g. <code>15</code> for 15% off).\nUse <code>0</code> to disable.',
      image_file_id:  'Send new product image:',
    };

    // Fetch current value of the field
    const currentProduct = db.getProduct(productId);
    let currentRaw = '';
    let displayLabel = '(empty)';
    if (currentProduct) {
      const raw = currentProduct[field];
      if (raw === null || raw === undefined || raw === '') {
        currentRaw = '';
        displayLabel = '(empty)';
      } else if (field === 'requires_email' || field === 'is_active') {
        currentRaw = String(raw);
        displayLabel = raw ? 'Yes (1)' : 'No (0)';
      } else if (field === 'image_file_id') {
        currentRaw = '';
        displayLabel = raw ? '(image already set)' : '(no image)';
      } else {
        currentRaw = String(raw);
        displayLabel = currentRaw;
      }
    }

    // Set up the edit state
    const keepKb = {
      inline_keyboard: [
        [{ text: '🎨 Choose Emoji from Library', callback_data: 'admin_emoji_picker' }],
        [{ text: '✋ Keep Current (no change)', callback_data: `admin_edit_p_${productId}` }],
        [{ text: '🔙 Back', callback_data: 'admin_panel' }],
      ],
    };

    if (field === 'sales_count') {
      session.set(userId, States.ADMIN_SALES_COUNT_SET, { editProductId: productId });
    } else {
      session.set(userId, States.ADMIN_EDIT_VALUE, { editProductId: productId, editField: field });
    }

    // Send the prompt message
    await bot.editMessageText(
      `✏️ <b>Editing: ${field}</b>\n\n` + (prompts[field] || 'Enter new value:'),
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: keepKb }
    );

    // Send the current value as a SEPARATE tap-to-copy message
    // This way admin can long-press to copy/edit it
    if (currentRaw && currentRaw.length > 0) {
      // Split into chunks if too long (Telegram max ~4000)
      const CHUNK = 3500;
      if (currentRaw.length <= CHUNK) {
        await bot.sendMessage(
          chatId,
          `📋 <b>Current value</b> (tap text below to copy):\n\n<code>${escapeHtml(currentRaw)}</code>`,
          { parse_mode: 'HTML' }
        );
      } else {
        await bot.sendMessage(
          chatId,
          `📋 <b>Current value</b> (long — split into parts, tap each to copy):`,
          { parse_mode: 'HTML' }
        );
        for (let i = 0; i < currentRaw.length; i += CHUNK) {
          const part = currentRaw.slice(i, i + CHUNK);
          await bot.sendMessage(
            chatId,
            `<code>${escapeHtml(part)}</code>`,
            { parse_mode: 'HTML' }
          );
        }
      }
    } else {
      await bot.sendMessage(
        chatId,
        `📋 <b>Current value:</b> <i>${displayLabel}</i>`,
        { parse_mode: 'HTML' }
      );
    }
    return;
  }

  // ── Delete product ────────────────────────────────────────────────
  if (/^admin_delete_p_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product   = db.getProduct(productId);
    await bot.editMessageText(
      `⚠️ <b>Delete:</b> ${product?.title}?\n\nThis cannot be undone.`,
      {
        chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: adminConfirmKb(`admin_confirm_delete_${productId}`, 'admin_delete_product'),
      }
    );
    return;
  }
  if (/^admin_confirm_delete_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    db.softDeleteProduct(productId);
    await bot.editMessageText('✅ Product deleted.', {
      chat_id: chatId, message_id: msgId, reply_markup: adminBackKb(),
    });
    return;
  }

  // ── Stock management ──────────────────────────────────────────────
  if (data === 'admin_stock') {
    const products = db.getAllActiveProducts();
    await bot.editMessageText('📦 <b>Stock Management</b>\n\nSelect product:', {
      chat_id: chatId, message_id: msgId,
      parse_mode: 'HTML', reply_markup: adminProductsKb(products, 'stock_select'),
    });
    return;
  }
  if (/^admin_stock_select_\d+$/.test(data)) {
    const productId  = parseInt(data.split('_').pop(), 10);
    const product    = db.getProduct(productId);
    const itemStats  = items.getItemStats(productId);
    const stockQty   = product?.stock_quantity || 0;
    const statusLine = stockQty === 0
      ? '❌ <b>OUT OF STOCK</b>'
      : '✅ <b>IN STOCK</b>';

    await bot.editMessageText(
      `📦 <b>${product.title}</b>\n\n` +
      `💵 Price: <b>${formatPrice(product.price)}</b>\n` +
      `${statusLine}\n` +
      `📊 Stock quantity: <b>${stockQty}</b>\n` +
      `📋 Available items: <b>${itemStats.available}</b>\n` +
      `📈 Sales count: <b>${product.sales_count || 0}</b>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminStockManageKb(productId) }
    );
    return;
  }

  // ── Add stock items (product_items) ──────────────────────────────
  if (/^admin_stock_add_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product   = db.getProduct(productId);
    session.set(userId, States.ADMIN_STOCK_DATA, { stockProductId: productId });

    const instructions =
      `📦 <b>Add Stock Items — ${product.title}</b>\n\n` +
      `Separate items using <b>#</b>:\n` +
      `<code>item1#item2#item3</code>\n\n` +
      `Each item can be anything (key, account, code, url, etc.).\n` +
      `Example:\n` +
      `<code>user1@mail.com:pass1#user2@mail.com:pass2</code>\n` +
      `<code>KEY-AAAA-1111#KEY-BBBB-2222</code>`;

    await bot.editMessageText(instructions, {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: backToProductEditKb(productId),
    });
    return;
  }

  // ── Remove from stock_quantity ───────────────────────────────────
  if (/^admin_stock_removeqty_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product   = db.getProduct(productId);
    session.set(userId, States.ADMIN_STOCK_REMOVE_QTY, { stockProductId: productId });
    await bot.editMessageText(
      `➖ <b>Remove Quantity</b>\n\n` +
      `Product: <b>${product.title}</b>\n` +
      `Current quantity: <b>${product.stock_quantity || 0}</b>\n\n` +
      `Enter quantity to remove (e.g. 20):\n` +
      `<i>Example: current=100, remove=20 → new=80</i>\n` +
      `<i>Stock will never go below 0.</i>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: backToProductEditKb(productId) }
    );
    return;
  }

  // ── Set stock_quantity manually ───────────────────────────────────
  if (/^admin_stock_setqty_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product   = db.getProduct(productId);
    session.set(userId, States.ADMIN_STOCK_SET_QTY, { stockProductId: productId });
    await bot.editMessageText(
      `✏️ <b>Set Stock Manually</b>\n\n` +
      `Product: <b>${product.title}</b>\n` +
      `Current quantity: <b>${product.stock_quantity || 0}</b>\n\n` +
      `Enter the <b>exact</b> new stock quantity (replaces current value):\n` +
      `<i>Example: current=5, set=100 → new=100</i>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: backToProductEditKb(productId) }
    );
    return;
  }

  // ── Set stock to 0 (with confirmation) ───────────────────────────
  if (/^admin_stock_zero_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product   = db.getProduct(productId);
    await bot.editMessageText(
      `🔄 <b>Set Stock to 0</b>\n\n` +
      `Product: <b>${product.title}</b>\n` +
      `Current stock: <b>${product.stock_quantity || 0}</b>\n\n` +
      `⚠️ Are you sure you want to set this product stock to 0?`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: confirmZeroStockKb(productId) }
    );
    return;
  }
  if (/^admin_stock_zero_confirm_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product   = db.getProduct(productId);
    items.clearUnsoldItems(productId);
    db.clearUnsoldStock(productId);
    db.setStockQuantity(productId, 0);
    await bot.editMessageText(
      `✅ <b>Stock set to 0.</b>\n\n<b>${product.title}</b> is now ❌ <b>OUT OF STOCK</b>.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: backToProductEditKb(productId) }
    );
    return;
  }

  // ── View stock count ──────────────────────────────────────────────
  if (/^admin_stock_view_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product   = db.getProduct(productId);
    const itemStats = items.getItemStats(productId);
    const stockQty  = product?.stock_quantity || 0;
    const statusLine = stockQty === 0 ? '❌ <b>OUT OF STOCK</b>' : '✅ <b>IN STOCK</b>';

    let viewText =
      `📦 <b>${product.title}</b>\n\n` +
      `${statusLine}\n` +
      `📊 Stock quantity: <b>${stockQty}</b>\n` +
      `📋 Available items: <b>${itemStats.available}</b>\n` +
      `🛒 Sold items: <b>${itemStats.sold}</b>\n` +
      `📈 Sales count: <b>${product.sales_count || 0}</b>`;

    const sample = items.getItemsPage(productId).slice(0, 5);
    if (sample.length > 0) {
      const sampleLines = sample.map((it, idx) => {
        return `${idx + 1}. <code>${(it.raw_content || '').slice(0, 50)}</code>`;
      }).join('\n');
      viewText += `\n\n<b>Sample available items:</b>\n${sampleLines}`;
      if (itemStats.available > 5) viewText += `\n<i>…and ${itemStats.available - 5} more</i>`;
    } else {
      viewText += '\n\n<i>No items in inventory yet.</i>';
    }

    await bot.editMessageText(viewText, {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: backToProductEditKb(productId),
    });
    return;
  }

  // ── Show ALL stock items in detail (admin only) ──────────────────
  if (/^admin_stock_full_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product   = db.getProduct(productId);
    const all       = items.getAllAvailable(productId);

    // Also get legacy stock items
    const legacyStock = db.getStockItems(productId);

    if (!all.length && !legacyStock.length) {
      await bot.editMessageText(
        `📋 <b>${product.title}</b> — Full Stock\n\n<i>No available items in inventory.</i>`,
        { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: backToProductEditKb(productId) }
      );
      return;
    }

    // Build numbered list of all available items (product_items)
    const lines = all.map((it, idx) => `${idx + 1}. <code>${escapeHtml(it.raw_content || '')}</code>`);
    // Add legacy stock items with their IDs for deletion
    const legacyLines = legacyStock.map((it, idx) => `L${idx + 1}. [#${it.id}] <code>${escapeHtml(it.content || '')}</code>`);
    const allLines = [...lines, ...legacyLines];

    const header =
      `📋 <b>${product.title}</b> — Full Stock\n` +
      `📦 <b>Total available:</b> ${all.length + legacyStock.length}\n` +
      `━━━━━━━━━━━━━━━━━━\n\n`;

    const MAX = 3800;
    let buf = header;
    const chunks = [];
    for (const line of allLines) {
      if ((buf + line + '\n').length > MAX) { chunks.push(buf); buf = ''; }
      buf += line + '\n';
    }
    if (buf) chunks.push(buf);

    // First chunk: edit current message
    await bot.editMessageText(chunks[0], {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
      reply_markup: chunks.length === 1 ? backToProductEditKb(productId) : undefined,
    }).catch(() => {});

    // Remaining chunks: send as new messages
    for (let i = 1; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1;
      await bot.sendMessage(chatId, chunks[i], {
        parse_mode: 'HTML',
        reply_markup: isLast ? backToProductEditKb(productId) : undefined,
      });
    }

    // Send delete buttons for ALL items — both product_items and legacy stock
    // Combine into one list with type marker
    const deletables = [
      ...all.map((it) => ({ id: it.id, content: it.raw_content, type: 'item' })),
      ...legacyStock.map((it) => ({ id: it.id, content: it.content, type: 'stock' })),
    ];

    if (deletables.length > 0) {
      // Build keyboard with delete buttons (max 20 at a time)
      const { mk } = require('../utils/keyboard') || {};
      const buildKb = (rows) => ({ inline_keyboard: rows });
      const rows = deletables.slice(0, 20).map((it) => {
        const preview = String(it.content || '').slice(0, 30);
        const prefix  = it.type === 'item' ? 'i' : 's';
        return [{ text: `🗑 #${it.id}: ${preview}`, callback_data: `admin_del_stock_item_${prefix}_${it.id}` }];
      });
      rows.push([{ text: '🔙 Back to Product', callback_data: `admin_edit_p_${productId}` }]);
      await bot.sendMessage(
        chatId,
        `🗑 <b>Delete a specific account/code:</b>\nTap any item below to remove it from stock.`,
        { parse_mode: 'HTML', reply_markup: buildKb(rows) }
      );
    }
    return;
  }

  if (/^admin_stock_clear_\d+$/.test(data)) {
    const productId    = parseInt(data.split('_').pop(), 10);
    const product      = db.getProduct(productId);
    const itemsCleared = items.clearUnsoldItems(productId);
    db.clearUnsoldStock(productId);
    db.setStockQuantity(productId, 0);
    await bot.editMessageText(
      `✅ <b>All unsold stock cleared.</b>\n\n` +
      `📦 ${product.title}\n` +
      `🗑 Cleared: ${itemsCleared} items\n` +
      `📊 Stock quantity reset to 0.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: backToProductEditKb(productId) }
    );
    return;
  }

  // ── Users ─────────────────────────────────────────────────────────
  if (data === 'admin_users') {
    const users = db.getAllUsers();
    await bot.editMessageText(`👥 <b>Users</b> (${users.length} total)`, {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminUsersKb(users),
    });
    return;
  }
  if (/^admin_user_\d+$/.test(data)) {
    const targetId = parseInt(data.split('_').pop(), 10);
    const user     = db.getUser(targetId);
    const orders   = db.getUserOrders(targetId);
    if (!user) { await answer('❌ Not found.'); return; }
    const name = user.username || user.first_name || `User ${targetId}`;
    await bot.editMessageText(
      `👤 <b>${name}</b>\n\n🆔 <code>${targetId}</code>\n💰 ${formatPrice(user.balance)}\n` +
      `📦 Orders: ${orders.length}\n📅 Joined: ${(user.created_at || '').slice(0, 10)}\n` +
      `⚡ Status: ${user.is_banned ? '🚫 BANNED' : '✅ Active'}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminUserActionsKb(targetId, !!user.is_banned) }
    );
    return;
  }
  if (/^admin_toggle_ban_\d+$/.test(data)) {
    const targetId = parseInt(data.split('_').pop(), 10);
    const user     = db.getUser(targetId);
    db.banUser(targetId, !user?.is_banned);
    const updated  = db.getUser(targetId);
    await answer(updated.is_banned ? 'User banned 🚫' : 'User unbanned ✅');
    const name = updated.username || updated.first_name || `User ${targetId}`;
    await bot.editMessageText(
      `👤 <b>${name}</b>\n\n💰 ${formatPrice(updated.balance)}\n⚡ ${updated.is_banned ? '🚫 BANNED' : '✅ Active'}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminUserActionsKb(targetId, !!updated.is_banned) }
    );
    return;
  }

  // ── Reset User Wallet to $0 ───────────────────────────────────────
  if (/^admin_user_resetwallet_\d+$/.test(data)) {
    const targetId = parseInt(data.split('_').pop(), 10);
    const user = db.getUser(targetId);
    if (!user) { await answer('❌ Not found'); return; }
    const name = user.username || user.first_name || `User ${targetId}`;
    await bot.editMessageText(
      `🔄 <b>Reset Wallet</b>\n\n` +
      `👤 User: <b>${escapeHtml(name)}</b> (<code>${targetId}</code>)\n` +
      `💰 Current Balance: <b>${formatPrice(user.balance)}</b>\n\n` +
      `⚠️ This will set their wallet balance to <b>$0.00</b>.\n` +
      `This action cannot be undone.\n\n` +
      `Are you sure?`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: adminResetWalletConfirmKb(targetId) }
    );
    return;
  }

  if (/^admin_user_resetwallet_confirm_\d+$/.test(data)) {
    const targetId = parseInt(data.split('_').pop(), 10);
    const user = db.getUser(targetId);
    if (!user) { await answer('❌ Not found'); return; }
    const previousBalance = user.balance;

    // Reset by adding -previousBalance (since updateBalance adds the amount)
    db.updateBalance(targetId, -previousBalance);
    db.addTransaction({
      userId:      targetId,
      type:        'admin_reset',
      amount:      -previousBalance,
      description: `Wallet reset to $0 by admin`,
      refId:       null,
      orderId:     null,
    });

    await answer('✅ Wallet reset to $0');

    // Notify user
    try {
      await bot.sendMessage(
        targetId,
        `⚠️ <b>Your wallet has been reset by admin.</b>\n\n` +
        `Previous balance: <b>${formatPrice(previousBalance)}</b>\n` +
        `New balance: <b>$0.00</b>\n\n` +
        `Contact support if you have questions.`,
        { parse_mode: 'HTML' }
      );
    } catch (e) {
      logger.warn(`Could not notify ${targetId} about wallet reset: ${e.message}`);
    }

    const name = user.username || user.first_name || `User ${targetId}`;
    await bot.editMessageText(
      `✅ <b>Wallet Reset Complete</b>\n\n` +
      `👤 User: <b>${escapeHtml(name)}</b>\n` +
      `💰 Previous: <b>${formatPrice(previousBalance)}</b>\n` +
      `💰 New: <b>$0.00</b>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back to User', callback_data: `admin_user_${targetId}` }]] } }
    );
    return;
  }

  // ── Confirm stock addition ────────────────────────────────────────
  if (data === 'admin_stock_confirm_yes') {
    const sess = session.get(userId);
    if (sess.state !== States.ADMIN_STOCK_CONFIRM) {
      await answer('❌ Session expired. Please try again.');
      return;
    }
    const { stockProductId, stockItems, prevStock } = sess.data;
    const product = db.getProduct(stockProductId);
    if (!product) { await answer('❌ Product not found'); return; }

    const wasZero = prevStock === 0;
    logger.info(`Admin ${userId} CONFIRMED adding ${stockItems.length} stock items to product ${stockProductId}`);

    const count = items.insertItems(stockProductId, stockItems);
    const newQty = db.adjustStockQuantity(stockProductId, count).after;
    session.clear(userId);

    await bot.editMessageText(
      `✅ <b>Stock Items Added Successfully!</b>\n\n` +
      `📦 <b>Product:</b> ${escapeHtml(product.title)}\n` +
      `➕ <b>Items added:</b> ${count}\n` +
      `📊 <b>Previous stock:</b> ${prevStock}\n` +
      `📊 <b>New stock:</b> ${newQty}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: backToProductEditKb(stockProductId) }
    );

    // ── BROADCAST to channel & group ───────────────────────────────
    try {
      const fresh = db.getProduct(stockProductId);
      const botUserSC = await bot.getMe().catch(() => ({ username: '' }));
      const kbSC = { inline_keyboard: [[{ text: '🛒 Buy now', url: `https://t.me/${botUserSC.username}?start=p_${fresh.id}` }]] };
      const stockText = buildStockUpdateText(fresh, count);
      await autoPublishWithPhoto(bot, fresh, stockText, kbSC);
      logger.info(`Stock broadcast sent for product ${fresh.id}`);
    } catch (e) {
      logger.warn(`Stock broadcast failed: ${e.message}`);
    }

    // Notify out-of-stock subscribers
    if (wasZero && newQty > 0) {
      const notified = await notifyBackInStockSubscribers(bot, stockProductId);
      if (notified > 0) {
        await bot.sendMessage(chatId,
          `🔔 Notified <b>${notified}</b> waiting user(s) that stock is available again.`,
          { parse_mode: 'HTML' });
      }
    }

    // Pre-Order check
    try {
      const pending = db.getReservedPreordersByProduct(stockProductId);
      if (pending.length > 0) {
        await bot.sendMessage(
          chatId,
          `🔜 <b>Pre-Order Notice</b>\n\n` +
          `📦 Product: ${escapeHtml(product.title)}\n` +
          `👥 Pending Pre-Orders: <b>${pending.length}</b>\n\n` +
          `Do you want to deliver these pre-orders now?\n\n` +
          `<i>⚠️ If you added wrong items by mistake, choose "No" to skip.</i>`,
          { parse_mode: 'HTML',
            reply_markup: adminPreorderConfirmDeliverKb(stockProductId, pending.length) }
        );
      }
    } catch (e) {
      logger.warn(`Pre-order notice error: ${e.message}`);
    }
    return;
  }

  // ── View User's Top-Up History ────────────────────────────────────
  if (/^admin_user_topups_\d+$/.test(data)) {
    const targetId = parseInt(data.split('_').pop(), 10);
    const user = db.getUser(targetId);
    if (!user) { await answer('❌ Not found'); return; }
    const name = user.username || user.first_name || `User ${targetId}`;

    // Get all transactions for this user
    const allTx = db.getUserTransactions(targetId);

    // Filter for top-ups: deposits, admin_credit, refunds
    const topups = allTx.filter(t => ['deposit', 'admin_credit', 'refund', 'referral', 'referral_cashback'].includes(t.type));

    if (!topups.length) {
      await bot.editMessageText(
        `💳 <b>${escapeHtml(name)}'s Top-Up History</b>\n\n` +
        `No top-ups or credits found for this user.`,
        { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 Back to User', callback_data: `admin_user_${targetId}` }]] } }
      );
      return;
    }

    // Calculate totals by type
    let totalDeposits = 0;
    let totalAdminCredits = 0;
    let totalRefunds = 0;
    let totalReferrals = 0;
    topups.forEach(t => {
      const a = Number(t.amount) || 0;
      if (t.type === 'deposit') totalDeposits += a;
      else if (t.type === 'admin_credit') totalAdminCredits += a;
      else if (t.type === 'refund') totalRefunds += a;
      else if (t.type === 'referral' || t.type === 'referral_cashback') totalReferrals += a;
    });

    const typeEmoji = {
      deposit: '💰',
      admin_credit: '👨‍💼',
      refund: '↩️',
      referral: '👥',
      referral_cashback: '🎁',
    };
    const typeLabel = {
      deposit: 'User Top-Up',
      admin_credit: 'Admin Add',
      refund: 'Refund',
      referral: 'Referral Bonus',
      referral_cashback: 'Cashback',
    };

    // Format list (latest first, max 20)
    const lines = topups.slice(0, 20).map((t, i) => {
      const emoji = typeEmoji[t.type] || '💵';
      const label = typeLabel[t.type] || t.type;
      const date = (t.created_at || '').slice(0, 16);
      const desc = (t.description || '').slice(0, 60);
      return `${i + 1}. ${emoji} <b>${formatPrice(Math.abs(t.amount))}</b> — ${label} <code>#${t.id}</code>\n` +
             `   📅 ${date}\n` +
             (desc ? `   📝 <i>${escapeHtml(desc)}</i>` : '');
    }).join('\n\n');

    // Build cancel buttons for first 5 deposits
    const cancelRows = topups.slice(0, 5)
      .filter(t => t.type === 'deposit' || t.type === 'admin_credit')
      .map(t => [{
        text: `❌ Cancel #${t.id} (${formatPrice(Math.abs(t.amount))})`,
        callback_data: `admin_cancel_topup_${t.id}_${targetId}`,
      }]);
    cancelRows.push([{ text: '🔙 Back to User', callback_data: `admin_user_${targetId}` }]);

    const total = totalDeposits + totalAdminCredits + totalRefunds + totalReferrals;

    await bot.editMessageText(
      `💳 <b>${escapeHtml(name)}'s Top-Up History</b>\n` +
      `🆔 <code>${targetId}</code>\n\n` +
      `📊 <b>Summary:</b>\n` +
      `💰 User Top-Ups: <b>${formatPrice(totalDeposits)}</b>\n` +
      `👨‍💼 Admin Credits: <b>${formatPrice(totalAdminCredits)}</b>\n` +
      `↩️ Refunds: <b>${formatPrice(totalRefunds)}</b>\n` +
      (totalReferrals > 0 ? `🎁 Referral Bonuses: <b>${formatPrice(totalReferrals)}</b>\n` : '') +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 <b>Total Credited:</b> ${formatPrice(total)}\n\n` +
      `📋 <b>Latest ${topups.length > 20 ? 20 : topups.length} transactions:</b>\n\n` +
      lines +
      (cancelRows.length > 1 ? `\n\n⚠️ <b>Cancel a fraudulent top-up below:</b>` : ''),
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: cancelRows } }
    );
    return;
  }

  // ── Cancel a top-up (fraud/mistake) ───────────────────────────────
  if (/^admin_cancel_topup_\d+_\d+$/.test(data)) {
    const parts = data.split('_');
    const txId = parseInt(parts[3], 10);
    const targetId = parseInt(parts[4], 10);

    const tx = db.getTransactionById(txId);
    if (!tx) { await answer('❌ Not found'); return; }
    if (tx.user_id !== targetId) { await answer('❌ Mismatch'); return; }
    if (!['deposit', 'admin_credit'].includes(tx.type)) {
      await answer('❌ Only deposits or admin credits can be cancelled');
      return;
    }

    const amount = Math.abs(Number(tx.amount));
    const user = db.getUser(targetId);
    const name = user?.username || user?.first_name || `User ${targetId}`;

    await bot.editMessageText(
      `⚠️ <b>Confirm Cancellation</b>\n\n` +
      `🆔 Transaction #${tx.id}\n` +
      `👤 User: ${escapeHtml(name)}\n` +
      `💵 Amount to refund: <b>${formatPrice(amount)}</b>\n` +
      `💰 Current balance: ${formatPrice(user?.balance || 0)}\n` +
      `💵 After cancel: <b>${formatPrice((user?.balance || 0) - amount)}</b>\n\n` +
      `📝 Reason: ${escapeHtml(tx.description || 'N/A')}\n\n` +
      `<b>⚠️ This will:</b>\n` +
      `• Subtract ${formatPrice(amount)} from user's balance\n` +
      `• Mark this transaction as cancelled\n` +
      `• Notify the user\n\n` +
      `Are you sure?`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: '✅ Yes, Cancel & Refund', callback_data: `admin_confirm_cancel_topup_${txId}` }],
          [{ text: '🔙 No, Go Back', callback_data: `admin_user_topups_${targetId}` }],
        ] } }
    );
    return;
  }

  if (/^admin_confirm_cancel_topup_\d+$/.test(data)) {
    const txId = parseInt(data.split('_').pop(), 10);
    const tx = db.getTransactionById(txId);
    if (!tx) { await answer('❌ Not found'); return; }

    const amount = Math.abs(Number(tx.amount));
    const targetId = tx.user_id;
    const user = db.getUser(targetId);

    // Subtract from balance
    db.updateBalance(targetId, -amount);

    // Add a cancel transaction record
    db.addTransaction({
      userId: targetId,
      type: 'admin_cancel',
      amount: -amount,
      description: `Admin cancelled tx #${txId} (was: ${tx.type})`,
      refId: tx.ref_id || null,
      orderId: null,
    });

    // Notify the user
    try {
      await bot.sendMessage(targetId,
        `⚠️ <b>Top-Up Cancelled</b>\n\n` +
        `Your top-up of <b>${formatPrice(amount)}</b> has been cancelled by admin.\n\n` +
        `If you believe this is a mistake, please contact support.`,
        { parse_mode: 'HTML' }
      );
    } catch (e) {
      logger.warn(`Cancel notify failed: ${e.message}`);
    }

    const updated = db.getUser(targetId);
    await bot.editMessageText(
      `✅ <b>Top-Up Cancelled</b>\n\n` +
      `💵 Amount removed: <b>${formatPrice(amount)}</b>\n` +
      `💰 New balance: <b>${formatPrice(updated?.balance || 0)}</b>\n\n` +
      `User has been notified.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: '🔙 Back to User', callback_data: `admin_user_${targetId}` }],
        ] } }
    );
    return;
  }

  // ── View User's Purchases ─────────────────────────────────────────
  if (/^admin_user_orders_\d+$/.test(data)) {
    const targetId = parseInt(data.split('_').pop(), 10);
    const user     = db.getUser(targetId);
    if (!user) { await answer('❌ Not found.'); return; }
    const orders = db.getUserOrders(targetId);
    const name = user.username || user.first_name || `User ${targetId}`;

    if (!orders.length) {
      await bot.editMessageText(
        `📦 <b>${escapeHtml(name)}'s Purchases</b>\n\nNo orders yet.`,
        { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 Back to User', callback_data: `admin_user_${targetId}` }]] } }
      );
      return;
    }

    // Stats
    const delivered  = orders.filter(o => o.status === 'delivered').length;
    const totalSpent = orders.filter(o => o.status === 'delivered').reduce((s, o) => s + (o.total_price || 0), 0);

    await bot.editMessageText(
      `📦 <b>${escapeHtml(name)}'s Purchases</b>\n\n` +
      `🆔 User: <code>${targetId}</code>\n` +
      `📊 Total Orders: <b>${orders.length}</b>\n` +
      `✅ Delivered: <b>${delivered}</b>\n` +
      `💰 Total Spent: <b>${formatPrice(totalSpent)}</b>\n\n` +
      `Tap an order to see details (showing latest 15):`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: adminUserOrdersKb(targetId, orders) }
    );
    return;
  }

  // ── View single order from user purchases ─────────────────────────
  if (/^admin_user_order_\d+$/.test(data)) {
    const orderId = parseInt(data.split('_').pop(), 10);
    const order = db.getOrder(orderId);
    if (!order) { await answer('❌ Order not found.'); return; }

    const product = db.getProduct(order.product_id);
    const statusEmoji = { pending: '⏳', delivered: '✅', cancelled: '❌' };
    const emoji = statusEmoji[order.status] || '❓';

    // Main info (no delivered content yet)
    const mainText =
      `📦 <b>Order #${order.id}</b>\n\n` +
      `${emoji} <b>Status:</b> ${order.status.toUpperCase()}\n` +
      `🛒 <b>Product:</b> ${escapeHtml(order.product_title || (product?.title || ''))}\n` +
      `🔢 <b>Quantity:</b> ${order.quantity}\n` +
      (order.email ? `📧 <b>Email:</b> ${escapeHtml(order.email)}\n` : '') +
      `💵 <b>Total:</b> ${formatPrice(order.total_price)}\n` +
      `💳 <b>Method:</b> ${order.payment_method || 'n/a'}\n` +
      `👤 <b>User:</b> <code>${order.user_id}</code>\n` +
      `📅 <b>Created:</b> ${(order.created_at || '').slice(0, 16)}\n` +
      (order.paid_at ? `✅ <b>Paid:</b> ${(order.paid_at || '').slice(0, 16)}\n` : '');

    await bot.editMessageText(
      mainText,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: order.delivered_content ? undefined : adminUserOrderDetailKb(order.user_id) }
    );

    // Send full delivered content if exists (in chunks)
    if (order.delivered_content) {
      const fullContent = order.delivered_content;
      const MAX_CHUNK = 3500;

      await bot.sendMessage(
        chatId,
        `━━━━━━━━━━━━━━━━━━━━\n🎁 <b>Delivered Content (Full):</b>\n━━━━━━━━━━━━━━━━━━━━`,
        { parse_mode: 'HTML' }
      );

      for (let i = 0; i < fullContent.length; i += MAX_CHUNK) {
        const chunk = fullContent.slice(i, i + MAX_CHUNK);
        try {
          await bot.sendMessage(chatId, `<code>${escapeHtml(chunk)}</code>`, { parse_mode: 'HTML' });
        } catch (e) {
          await bot.sendMessage(chatId, chunk).catch(() => {});
        }
      }

      await bot.sendMessage(
        chatId,
        `━━━━━━━━━━━━━━━━━━━━\n📦 End of order content`,
        { parse_mode: 'HTML', reply_markup: adminUserOrderDetailKb(order.user_id) }
      );
    }
    return;
  }

  // ── Orders ────────────────────────────────────────────────────────
  if (data === 'admin_orders') {
    const orders = db.getAllOrders();
    await bot.editMessageText(`📋 <b>All Orders</b> (${orders.length} shown)`, {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminOrdersKb(orders),
    });
    return;
  }
  if (/^admin_order_\d+$/.test(data)) {
    const orderId = parseInt(data.split('_').pop(), 10);
    const order   = db.getOrder(orderId);
    if (!order) { await answer('❌ Not found.'); return; }
    const u = db.getUser(order.user_id);
    const username = u?.username ? `@${u.username}` : '—';
    const fullName = [u?.first_name, u?.last_name].filter(Boolean).join(' ') || '—';
    const isVip = u && db.isVIP(order.user_id) ? '👑 VIP' : '';

    const text =
      `📋 <b>Order #${orderId}</b> ${isVip}\n\n` +
      `👤 <b>Customer</b>\n` +
      `   Name: ${escapeHtml(fullName)}\n` +
      `   Username: ${escapeHtml(username)}\n` +
      `   ID: <code>${order.user_id}</code>\n` +
      `   Balance: ${formatPrice(u?.balance || 0)}\n\n` +
      `📦 <b>Product:</b> ${escapeHtml(order.product_title || 'Unknown')}\n` +
      `🔢 <b>Qty:</b> ${order.quantity}\n` +
      (order.email ? `📧 <b>Email:</b> ${escapeHtml(order.email)}\n` : '') +
      `💵 <b>Total:</b> ${formatPrice(order.total_price)}\n` +
      `💳 <b>Payment:</b> ${escapeHtml(order.payment_method || 'N/A')}\n` +
      `⚡ <b>Status:</b> ${escapeHtml(order.status)}\n` +
      `📅 <b>Date:</b> ${(order.created_at || '').slice(0, 16)}` +
      (order.delivered_content ? `\n\n🎁 <b>Delivered:</b>\n<code>${escapeHtml(String(order.delivered_content).slice(0, 300))}</code>` : '');

    const kb = { inline_keyboard: [
      [{ text: '👤 View Customer Profile', callback_data: `admin_user_${order.user_id}` }],
      [{ text: '🔙 Back to Orders', callback_data: 'admin_orders' }],
    ] };

    try {
      await bot.editMessageText(text, { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: kb });
    } catch (e) {
      logger.warn(`Order view failed: ${e.message}`);
      try { await bot.deleteMessage(chatId, msgId); } catch (e2) {}
      await bot.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup: kb });
    }
    return;
  }

  // ── Pending payments ──────────────────────────────────────────────
  if (data === 'admin_pending') {
    const payments = db.getPendingPayments();
    if (!payments.length) {
      await bot.editMessageText('💳 <b>No pending payments.</b>', {
        chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb(),
      });
      return;
    }
    const lines = payments.map((p) => {
      const name = p.username || p.first_name || `User ${p.user_id}`;
      return `• #${p.id} — ${name} — $${Number(p.amount).toFixed(2)} — ${p.type} — ${(p.created_at || '').slice(0, 16)}`;
    }).join('\n');
    await bot.editMessageText(`💳 <b>Pending Payments (${payments.length})</b>\n\n${lines}`, {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb(),
    });
    return;
  }

  // ── Broadcast ─────────────────────────────────────────────────────
  if (data === 'admin_broadcast') {
    session.set(userId, States.ADMIN_BROADCAST_MSG, {});
    await bot.editMessageText(
      '📣 <b>Broadcast</b>\n\nWrite the message to send to ALL users.\nSupports HTML formatting.',
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }
  if (data === 'admin_confirm_broadcast') {
    const d = session.get(userId).data;
    session.clear(userId);
    await bot.editMessageText('📣 Broadcasting…', { chat_id: chatId, message_id: msgId });
    const { sent, failed } = await broadcastToUsers(bot, d.broadcastText);
    await bot.editMessageText(
      `✅ <b>Broadcast Complete!</b>\n\n✅ Sent: ${sent}\n❌ Failed: ${failed}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }

  // ── Statistics ────────────────────────────────────────────────────
  if (data === 'admin_stats') {
    const s = db.getStats();
    const topList = s.topProducts
      .map((p, i) => `  ${i + 1}. ${p.title} — ${p.sales_count || p.sold_count || 0} sold`)
      .join('\n') || '  No data yet';
    await bot.editMessageText(
      `📊 <b>Store Statistics</b>\n\n` +
      `👥 Total Users: <b>${s.totalUsers}</b>\n🆕 New Today: <b>${s.newToday}</b>\n\n` +
      `📦 Total Orders: <b>${s.totalOrders}</b>\n✅ Delivered: <b>${s.delivered}</b>\n⏳ Pending: <b>${s.pending}</b>\n\n` +
      `💰 Revenue: <b>${formatPrice(s.revenue)}</b>\n\n🏆 <b>Top Products:</b>\n${topList}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }

  // ── Sort Products ─────────────────────────────────────────────────
  if (data === 'admin_sort_products') {
    const products = db.getAllProductsForSorting();
    if (!products.length) {
      await bot.editMessageText('📦 No products to sort.', {
        chat_id: chatId, message_id: msgId, reply_markup: adminBackKb(),
      });
      return;
    }
    await bot.editMessageText(
      '↕️ <b>Sort Products</b>\n\n' +
      'Each product shows: status, current order, title.\n' +
      'Tap the product name to set a custom number.\n' +
      'Tap ▲ to move up, ▼ to move down.',
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: adminSortProductsKb(products) }
    );
    return;
  }

  // Helper: rebuild display_order as 1,2,3,... from the current sorted list
  const renumberAll = () => {
    const all = db.getAllProductsForSorting();
    all.forEach((p, idx) => db.setDisplayOrder(p.id, idx + 1));
  };

  const refreshSortView = async () => {
    const products = db.getAllProductsForSorting();
    const total = products.length;
    await bot.editMessageText(
      `↕️ <b>Sort Products</b> (${total} products)\n\n` +
      `📌 Tap <b>#number</b> or <b>title</b> to set position.\n` +
      `▲ / ▼ to nudge up/down by one.\n` +
      `🟢 = active &nbsp; 🔴 = hidden`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: adminSortProductsKb(products) }
    );
  };

  // Move product up
  if (/^admin_moveup_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    renumberAll();
    const all = db.getAllProductsForSorting();
    const idx = all.findIndex((p) => p.id === productId);
    if (idx > 0) {
      const above = all[idx - 1];
      const curOrder   = idx + 1;
      const aboveOrder = idx;
      db.setDisplayOrder(productId, aboveOrder);
      db.setDisplayOrder(above.id, curOrder);
    }
    await answer('✅ Moved up');
    await refreshSortView();
    return;
  }

  // Move product down
  if (/^admin_movedown_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    renumberAll();
    const all = db.getAllProductsForSorting();
    const idx = all.findIndex((p) => p.id === productId);
    if (idx < all.length - 1 && idx !== -1) {
      const below = all[idx + 1];
      const curOrder   = idx + 1;
      const belowOrder = idx + 2;
      db.setDisplayOrder(productId, belowOrder);
      db.setDisplayOrder(below.id, curOrder);
    }
    await answer('✅ Moved down');
    await refreshSortView();
    return;
  }

  // Set position by number — show selection menu
  if (data === 'admin_sortbynum') {
    const products = db.getAllProductsForSorting();
    if (!products.length) {
      await answer('No products');
      return;
    }
    const rows = products.map((p, idx) => {
      const status = p.is_active ? '🟢' : '🔴';
      const title = (p.title || '').slice(0, 30);
      return [{ text: `#${idx + 1} ${status} ${title}`, callback_data: `admin_setorder_${p.id}` }];
    });
    rows.push([{ text: '🔙 Back', callback_data: 'admin_sort_products' }]);
    await bot.editMessageText(
      `🔢 <b>Select a Product</b>\n\nTap a product to set its position number.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: rows } }
    );
    return;
  }

  // Set custom order number
  if (/^admin_setorder_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product = db.getProduct(productId);
    if (!product) { await answer('❌ Not found'); return; }
    const total = db.getAllProductsForSorting().length;
    session.set(userId, States.ADMIN_SET_ORDER, { setOrderProductId: productId });
    await bot.editMessageText(
      `🔢 <b>Set Position for:</b>\n${product.title}\n\n` +
      `Current position: <b>#${product.display_order ?? 999}</b>\n` +
      `Total products: <b>${total}</b>\n\n` +
      `Enter the new position number (1 to ${total}):\n\n` +
      `<i>Other products will be auto-shifted to make room.</i>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'admin_sort_products' }]] } }
    );
    return;
  }

  // Auto-renumber (Reset orders to 1,2,3,...)
  if (data === 'admin_resetorder') {
    renumberAll();
    await answer('✅ Renumbered 1,2,3...');
    await refreshSortView();
    return;
  }

  // ── Profits ──────────────────────────────────────────────────────
  if (data === 'admin_profits') {
    await bot.editMessageText(
      '📈 <b>Profit Reports</b>\n\nSelect a time period:',
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminProfitsKb() }
    );
    return;
  }
  // Helper: format a profit block
  const formatProfitBlock = (label, data) => {
    const margin = data.revenue > 0 ? ((data.net_profit / data.revenue) * 100).toFixed(1) : '0.0';
    return `<b>${label}</b>\n\n` +
      `📦 Orders: <b>${data.orders_count || 0}</b>\n` +
      `💰 Revenue: <b>${formatPrice(data.revenue || 0)}</b>\n` +
      `💸 Cost: <b>${formatPrice(data.cost || 0)}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `📈 <b>Net Profit: ${formatPrice(data.net_profit || 0)}</b>\n` +
      `📊 Margin: <b>${margin}%</b>`;
  };

  if (data === 'admin_profit_today') {
    const stats = db.getProfitToday();
    await bot.editMessageText(
      `📅 ${formatProfitBlock("Today's Profit", stats)}\n\n` +
      `<i>💡 Add cost prices in Edit Product → Cost Price for accurate profit.</i>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminProfitsKb() }
    );
    return;
  }
  if (data === 'admin_profit_7days') {
    const stats = db.getProfitLast7Days();
    await bot.editMessageText(
      `📆 ${formatProfitBlock('Last 7 Days Profit', stats)}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminProfitsKb() }
    );
    return;
  }
  if (data === 'admin_profit_month') {
    const stats = db.getProfitThisMonth();
    await bot.editMessageText(
      `🗓 ${formatProfitBlock("This Month's Profit", stats)}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminProfitsKb() }
    );
    return;
  }
  if (data === 'admin_profit_breakdown') {
    const rows = db.getProfitByDay();
    if (!rows.length) {
      await bot.editMessageText('📊 No sales data yet.', {
        chat_id: chatId, message_id: msgId, reply_markup: adminProfitsKb(),
      });
      return;
    }
    const lines = rows.map((r) => {
      return `📅 <b>${r.day}</b> — 📈 ${formatPrice(r.net_profit)} (${r.orders_count} orders, rev ${formatPrice(r.revenue)})`;
    }).join('\n');
    await bot.editMessageText(
      `📊 <b>Daily Net Profit Breakdown (Last 30 days)</b>\n\n${lines}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminProfitsKb() }
    );
    return;
  }

  // ── Pre-Orders Main Menu ──────────────────────────────────────────
  if (data === 'admin_preorders') {
    const stats = db.getPreorderStats();
    await bot.editMessageText(
      `🔜 <b>Pre-Orders</b>\n\n` +
      `📊 Total: <b>${stats.total || 0}</b>\n` +
      `⏳ Reserved: <b>${stats.reserved || 0}</b>\n` +
      `✅ Delivered: <b>${stats.delivered || 0}</b>\n` +
      `💰 Total Revenue: <b>${formatPrice(stats.total_revenue || 0)}</b>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminPreordersMainKb() }
    );
    return;
  }

  if (data === 'admin_preorders_list') {
    const all = db.getAllPreorders();
    if (!all.length) {
      await bot.editMessageText('🔜 No pre-orders yet.', {
        chat_id: chatId, message_id: msgId, reply_markup: adminPreordersMainKb(),
      });
      return;
    }
    await bot.editMessageText(
      `📋 <b>All Pre-Orders</b> (showing latest 15)`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: adminPreordersListKb(all) }
    );
    return;
  }

  if (data === 'admin_preorders_manage') {
    const products = db.getAllActiveProducts();
    if (!products.length) {
      await bot.editMessageText('📦 No products available.', {
        chat_id: chatId, message_id: msgId, reply_markup: adminPreordersMainKb(),
      });
      return;
    }
    await bot.editMessageText(
      `⚙️ <b>Manage Pre-Orders by Product</b>\n\n` +
      `Format: ✅ = enabled, ⚪ = disabled\n` +
      `(reserved / max)`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: adminPreorderProductsKb(products) }
    );
    return;
  }

  // ── Confirm pre-order delivery (after stock was added) ────────────
  if (/^admin_pre_confirm_deliver_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const pending = db.getReservedPreordersByProduct(productId);
    if (!pending.length) {
      await bot.editMessageText('ℹ️ No pending pre-orders for this product.', {
        chat_id: chatId, message_id: msgId, reply_markup: adminBackKb(),
      });
      return;
    }
    const productLatest = db.getProduct(productId);
    let delivered = 0;
    let failed = 0;
    let lastError = null;

    for (const r of pending) {
      try {
        const itemContent = db.deliverOrder(0, productId, r.quantity, 'preorder', r.user_id);
        if (!itemContent) {
          failed++;
          continue;
        }
        db.markPreorderDelivered(r.id, itemContent);

        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const dateStr =
          pad(now.getDate()) + '/' + pad(now.getMonth() + 1) + '/' + now.getFullYear() +
          ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());

        const instr = (productLatest && productLatest.instruction)
          ? `\n━━━━━━━━━━━━━━━━━━━━\n📌 <b>Instructions:</b>\n${escapeHtml(productLatest.instruction)}\n` : '';

        const msg =
          `🎉 <b>Your Pre-Order is Ready!</b>\n\n` +
          `📦 ${escapeHtml(productLatest?.title || '')} ×${r.quantity}\n` +
          (r.email ? `📧 ${escapeHtml(r.email)}\n` : '') +
          `💵 ${formatPrice(r.total_paid)}\n` +
          `📅 Delivered: ${dateStr}\n\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🎁 <b>Your Product(s):</b>\n\n<code>${escapeHtml(itemContent)}</code>\n` +
          `━━━━━━━━━━━━━━━━━━━━${instr}\n` +
          `✨ Thank you for your patience!`;

        try {
          await bot.sendMessage(r.user_id, msg, { parse_mode: 'HTML' });
          delivered++;
          logger.info(`[PREORDER AUTO] Delivered preorder #${r.id} to user ${r.user_id}`);
        } catch (sendErr) {
          try {
            const plainMsg = msg.replace(/<\/?[^>]+>/g, '');
            await bot.sendMessage(r.user_id, plainMsg);
            delivered++;
          } catch (e2) {
            lastError = e2.message;
            failed++;
            logger.error(`[PREORDER AUTO FAIL] ${r.user_id}: ${e2.message}`);
          }
        }
      } catch (e) {
        lastError = e.message;
        failed++;
      }
    }

    await bot.editMessageText(
      `✅ <b>Pre-Order Delivery Complete</b>\n\n` +
      `📦 Product: ${escapeHtml(productLatest?.title || '')}\n` +
      `✅ Delivered: <b>${delivered}</b>\n` +
      (failed > 0 ? `⚠️ Failed: <b>${failed}</b>${lastError ? `\n(${escapeHtml(lastError)})` : ''}` : ''),
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Admin Panel', callback_data: 'admin_panel' }]] } }
    );
    return;
  }

  if (/^admin_pre_skip_deliver_\d+$/.test(data)) {
    await bot.editMessageText(
      `🚫 <b>Pre-Order delivery skipped.</b>\n\n` +
      `The stock you added remains in inventory.\n` +
      `You can deliver pre-orders manually from Pre-Orders → View All.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Admin Panel', callback_data: 'admin_panel' }]] } }
    );
    return;
  }

  // ── Search User ───────────────────────────────────────────────────
  if (data === 'admin_user_search') {
    session.set(userId, States.ADMIN_USER_SEARCH, {});
    await bot.editMessageText(
      `🔍 <b>Search User</b>\n\n` +
      `Type any of:\n` +
      `• User ID (e.g. <code>5626665035</code>)\n` +
      `• @username (with or without @)\n` +
      `• First name or last name\n\n` +
      `Partial matches are supported.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'admin_users' }]] } }
    );
    return;
  }

  // Setup pre-order for a specific product
  if (/^admin_pre_setup_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product = db.getProduct(productId);
    if (!product) { await answer('Not found'); return; }
    await bot.editMessageText(
      `⚙️ <b>Pre-Order: ${product.title}</b>\n\n` +
      `Status: ${product.preorder_enabled ? '✅ <b>ENABLED</b>' : '⚪ Disabled'}\n` +
      `Max Quantity: <b>${product.preorder_max || 0}</b>\n` +
      `Reserved So Far: <b>${product.preorder_count || 0}</b>\n` +
      `Remaining Slots: <b>${Math.max(0, (product.preorder_max || 0) - (product.preorder_count || 0))}</b>\n` +
      `Price: <b>${formatPrice(product.price)}</b>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: adminPreorderSetupKb(productId, !!product.preorder_enabled) }
    );
    return;
  }

  // Toggle enable/disable
  if (/^admin_pre_toggle_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product = db.getProduct(productId);
    const newVal = product.preorder_enabled ? 0 : 1;
    db.updateProduct(productId, 'preorder_enabled', newVal);
    await answer(newVal ? '✅ Pre-Order enabled' : '❌ Pre-Order disabled');
    const updated = db.getProduct(productId);
    await bot.editMessageText(
      `⚙️ <b>Pre-Order: ${updated.title}</b>\n\n` +
      `Status: ${updated.preorder_enabled ? '✅ <b>ENABLED</b>' : '⚪ Disabled'}\n` +
      `Max Quantity: <b>${updated.preorder_max || 0}</b>\n` +
      `Reserved So Far: <b>${updated.preorder_count || 0}</b>\n` +
      `Remaining Slots: <b>${Math.max(0, (updated.preorder_max || 0) - (updated.preorder_count || 0))}</b>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: adminPreorderSetupKb(productId, !!updated.preorder_enabled) }
    );
    return;
  }

  // Set max quantity
  if (/^admin_pre_setmax_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product = db.getProduct(productId);
    session.set(userId, States.ADMIN_PRE_SET_MAX, { preProductId: productId });
    await bot.editMessageText(
      `🔢 <b>Set Max Pre-Order Quantity</b>\n\n` +
      `Product: ${product.title}\n` +
      `Current max: <b>${product.preorder_max || 0}</b>\n\n` +
      `Enter new max quantity (number of slots customers can reserve):`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: `admin_pre_setup_${productId}` }]] } }
    );
    return;
  }

  // View reservations for a product
  if (/^admin_pre_reservations_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product = db.getProduct(productId);
    const reservations = db.getReservedPreordersByProduct(productId);
    if (!reservations.length) {
      await bot.editMessageText(
        `📋 <b>${product.title}</b>\n\nNo active reservations yet.`,
        { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: `admin_pre_setup_${productId}` }]] } }
      );
      return;
    }
    const lines = reservations.map((r, i) => {
      const name = r.username || r.first_name || `User ${r.user_id}`;
      const email = r.email ? `📧 ${r.email}` : '';
      return `${i+1}. <b>${name}</b> (<code>${r.user_id}</code>)\n` +
             `   Qty: ${r.quantity} | Paid: ${formatPrice(r.total_paid)} | ${(r.created_at || '').slice(0, 16)}\n` +
             (email ? `   ${email}\n` : '');
    }).join('\n');
    await bot.editMessageText(
      `📋 <b>Reservations for ${product.title}</b>\n\n${lines}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: '📦 Deliver All Now', callback_data: `admin_pre_deliverall_${productId}` }],
          [{ text: '🔙 Back', callback_data: `admin_pre_setup_${productId}` }],
        ] } }
    );
    return;
  }

  // Deliver all reservations of a product (uses available stock)
  if (/^admin_pre_deliverall_\d+$/.test(data)) {
    const productId = parseInt(data.split('_').pop(), 10);
    const product = db.getProduct(productId);
    const reservations = db.getReservedPreordersByProduct(productId);
    if (!reservations.length) {
      await answer('No reservations');
      return;
    }
    let delivered = 0;
    let failed    = 0;
    for (const r of reservations) {
      try {
        const content = db.deliverOrder(0, productId, r.quantity, 'preorder', r.user_id);
        if (!content) { failed++; continue; }
        db.markPreorderDelivered(r.id, content);

        // Send to user
        const purchaseDate = new Date().toLocaleString();
        const instr = product.instruction
          ? `\n━━━━━━━━━━━━━━━━━━━━\n📌 <b>Instructions:</b>\n${product.instruction}\n` : '';
        await bot.sendMessage(
          r.user_id,
          `🎉 <b>Your Pre-Order is Ready!</b>\n\n` +
          `📦 Order: ${product.title} ×${r.quantity}\n` +
          (r.email ? `📧 ${r.email}\n` : '') +
          `💵 ${formatPrice(r.total_paid)}\n` +
          `📅 Delivered: ${purchaseDate}\n\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🎁 <b>Your Product(s):</b>\n\n${content}\n` +
          `━━━━━━━━━━━━━━━━━━━━${instr}\n` +
          `✨ Thank you for your patience!`,
          { parse_mode: 'HTML' }
        ).catch(() => {});

        delivered++;
      } catch (e) {
        logger.warn(`Pre-order deliver fail #${r.id}: ${e.message}`);
        failed++;
      }
    }
    await bot.editMessageText(
      `📦 <b>Bulk Delivery Complete</b>\n\n` +
      `✅ Delivered: ${delivered}\n` +
      `❌ Failed (out of stock): ${failed}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: `admin_pre_setup_${productId}` }]] } }
    );
    return;
  }

  // Pre-order detail
  if (/^admin_pre_detail_\d+$/.test(data)) {
    const preId = parseInt(data.split('_').pop(), 10);
    const pr = db.getPreorderById(preId);
    if (!pr) { await answer('Not found'); return; }
    const product = db.getProduct(pr.product_id);
    const user = db.getUser(pr.user_id);
    const name = user?.username || user?.first_name || `User ${pr.user_id}`;

    // ── Product full details block ─────────────────────────────────
    let productBlock = '';
    if (product) {
      productBlock =
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `📦 <b>PRODUCT DETAILS</b>\n\n` +
        `🛒 <b>Name:</b> ${escapeHtml(product.title || '')}\n` +
        `📝 <b>Description:</b> ${escapeHtml((product.description || '').slice(0, 200))}\n` +
        `💵 <b>Price:</b> ${formatPrice(product.price)}\n` +
        (product.cost_price ? `💸 <b>Cost:</b> ${formatPrice(product.cost_price)}\n` : '') +
        `🛡 <b>Warranty:</b> ${product.warranty || 'N/A'}\n` +
        `📦 <b>Current Stock:</b> ${product.stock_quantity || 0}\n` +
        `📈 <b>Total Sales:</b> ${product.sales_count || 0}\n` +
        `🔜 <b>Pre-Order Reservations:</b> ${product.preorder_count || 0} / ${product.preorder_max || 0}\n` +
        (product.instruction ? `📌 <b>Instructions:</b>\n${escapeHtml(product.instruction.slice(0, 200))}\n` : '') +
        `━━━━━━━━━━━━━━━━━━━━\n`;
    }

    // Main info block (without delivered content)
    const mainText =
      `🔜 <b>Pre-Order #${pr.id}</b>\n\n` +
      `👤 <b>User:</b> ${escapeHtml(name)} (<code>${pr.user_id}</code>)\n` +
      `💰 <b>User Balance:</b> ${formatPrice(user?.balance || 0)}\n` +
      `🔢 <b>Quantity:</b> ${pr.quantity}\n` +
      (pr.email ? `📧 <b>Email:</b> ${escapeHtml(pr.email)}\n` : '') +
      `💵 <b>Paid:</b> ${formatPrice(pr.total_paid)}\n` +
      `💳 <b>Method:</b> ${pr.payment_method || 'n/a'}\n` +
      `📅 <b>Created:</b> ${(pr.created_at || '').slice(0, 16)}\n` +
      `📊 <b>Status:</b> ${pr.status.toUpperCase()}` +
      (pr.delivered_at ? `\n✅ <b>Delivered At:</b> ${(pr.delivered_at || '').slice(0, 16)}` : '') +
      `\n\n` + productBlock;

    // Send main info
    await bot.editMessageText(
      mainText,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: pr.status === 'delivered' ? undefined : adminPreorderDetailKb(pr.id, pr.status) }
    );

    // If delivered, send the full delivered content in separate messages (no truncation)
    if (pr.status === 'delivered' && pr.delivered_content) {
      const fullContent = pr.delivered_content;
      const MAX_CHUNK = 3500; // Safe Telegram chunk size

      // Header for delivered content
      await bot.sendMessage(
        chatId,
        `━━━━━━━━━━━━━━━━━━━━\n🎁 <b>Delivered Content (Full):</b>\n━━━━━━━━━━━━━━━━━━━━`,
        { parse_mode: 'HTML' }
      );

      // Split into chunks if too long
      for (let i = 0; i < fullContent.length; i += MAX_CHUNK) {
        const chunk = fullContent.slice(i, i + MAX_CHUNK);
        try {
          await bot.sendMessage(
            chatId,
            `<code>${escapeHtml(chunk)}</code>`,
            { parse_mode: 'HTML' }
          );
        } catch (e) {
          // Fallback: send plain text
          await bot.sendMessage(chatId, chunk).catch(() => {});
        }
      }

      // Footer with back button
      await bot.sendMessage(
        chatId,
        `━━━━━━━━━━━━━━━━━━━━\n📦 End of delivered content for Pre-Order #${pr.id}`,
        { parse_mode: 'HTML', reply_markup: adminPreorderDetailKb(pr.id, pr.status) }
      );
    }
    return;
  }

  // Deliver single pre-order — ASK ADMIN FOR THE CONTENT (manual delivery)
  if (/^admin_pre_deliver_\d+$/.test(data)) {
    const preId = parseInt(data.split('_').pop(), 10);
    const pr = db.getPreorderById(preId);
    if (!pr || pr.status !== 'reserved') { await answer('Not deliverable'); return; }
    const product = db.getProduct(pr.product_id);
    const user = db.getUser(pr.user_id);
    const name = user?.username || user?.first_name || `User ${pr.user_id}`;
    session.set(userId, States.ADMIN_PRE_SEND_CONTENT, { sendPreId: preId });
    logger.info(`[PREORDER DELIVER] Admin ${userId} preparing to send preorder #${preId} to user ${pr.user_id}`);
    await bot.editMessageText(
      `📦 <b>Send Pre-Order #${pr.id}</b>\n\n` +
      `👤 To: <b>${escapeHtml(name)}</b> (<code>${pr.user_id}</code>)\n` +
      `🛒 Product: ${escapeHtml(product?.title || '')}\n` +
      `🔢 Quantity: <b>${pr.quantity}</b>\n` +
      (pr.email ? `📧 Email: ${escapeHtml(pr.email)}\n` : '') +
      `💵 Paid: ${formatPrice(pr.total_paid)}\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `📝 <b>Now type the content to send to the customer.</b>\n\n` +
      `Example: Login email + password\n` +
      `Use # to separate multiple accounts if quantity > 1`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Cancel', callback_data: `admin_pre_detail_${preId}` }]] } }
    );
    return;
  }

  // Refund single pre-order
  if (/^admin_pre_refund_\d+$/.test(data)) {
    const preId = parseInt(data.split('_').pop(), 10);
    const pr = db.getPreorderById(preId);
    if (!pr || pr.status !== 'reserved') { await answer('Cannot refund'); return; }
    db.updateBalance(pr.user_id, pr.total_paid);
    db.addTransaction({
      userId:      pr.user_id,
      type:        'refund',
      amount:      pr.total_paid,
      description: `Pre-Order #${pr.id} refund`,
      refId:       null,
      orderId:     pr.order_id || null,
    });
    db.markPreorderRefunded(pr.id);
    db.incrementPreorderCount(pr.product_id, -pr.quantity);
    await bot.sendMessage(
      pr.user_id,
      `💸 Your pre-order #${pr.id} has been refunded.\n` +
      `Amount: <b>${formatPrice(pr.total_paid)}</b> added to your wallet.`,
      { parse_mode: 'HTML' }
    ).catch(() => {});
    await answer('✅ Refunded');
    await bot.editMessageText(
      `💸 <b>Pre-Order #${pr.id} Refunded</b>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'admin_preorders_list' }]] } }
    );
    return;
  }

  // ── Emoji Library ─────────────────────────────────────────────────
  // ── Emoji Picker (used during field editing) ──────────────────────
  if (data === 'admin_emoji_picker') {
    const emojis = db.getAllEmojis();
    if (!emojis.length) {
      await answer('Library is empty. Add emojis first.');
      return;
    }
    // Show as a grid of buttons (up to 30 emojis)
    const rows = [];
    let current = [];
    for (let i = 0; i < emojis.length && i < 30; i++) {
      const e = emojis[i];
      current.push({ text: `${e.fallback} ${e.name}`, callback_data: `admin_emoji_use_${e.id}` });
      if (current.length === 2) {
        rows.push(current);
        current = [];
      }
    }
    if (current.length) rows.push(current);
    rows.push([{ text: '🔙 Cancel', callback_data: 'admin_panel' }]);

    await bot.sendMessage(
      chatId,
      `🎨 <b>Pick an Emoji</b>\n\n` +
      `Tap one — the code will be sent to you as a copyable message.\n` +
      `<i>Then long-press it → Copy → paste into your text above.</i>`,
      { parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } }
    );
    return;
  }

  // ── Use a specific emoji (sends it as copyable code) ──────────────
  if (/^admin_emoji_use_\d+$/.test(data)) {
    const emojiDbId = parseInt(data.split('_').pop(), 10);
    const emoji = db.getEmojiById(emojiDbId);
    if (!emoji) { await answer('Not found'); return; }
    const code = `[emoji:${emoji.emoji_id}]${emoji.fallback}`;
    await bot.sendMessage(
      chatId,
      `✅ <b>Tap below to copy:</b>\n\n` +
      `<code>${code}</code>\n\n` +
      `Preview: <tg-emoji emoji-id="${emoji.emoji_id}">${emoji.fallback}</tg-emoji>\n\n` +
      `👆 Long-press → Copy → paste into your text above.`,
      { parse_mode: 'HTML' }
    );
    await answer('✅ Copy from message above');
    return;
  }

  if (data === 'admin_emojis') {
    const emojis = db.getAllEmojis();
    const emptyKb = { inline_keyboard: [
      [{ text: '➕ Add New Emoji', callback_data: 'admin_emoji_add' }],
      [{ text: '🔙 Back', callback_data: 'admin_panel' }],
    ] };

    if (!emojis.length) {
      const emptyText = `🎨 <b>Emoji Library</b>\n\n📭 Empty.\n\nAdd premium emojis here to reuse them anywhere.\nType <code>/emojis</code> anytime to see your library.`;
      try {
        await bot.editMessageText(emptyText, { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: emptyKb });
      } catch (e) {
        // Edit failed (was photo) - delete & send new
        try { await bot.deleteMessage(chatId, msgId); } catch (e2) {}
        await bot.sendMessage(chatId, emptyText, { parse_mode: 'HTML', reply_markup: emptyKb });
      }
      return;
    }

    // Build preview message with all emojis rendered live
    let preview = `🎨 <b>Emoji Library</b> (${emojis.length} emoji)\n\n`;
    preview += `Long-press any line to copy & paste it:\n\n`;
    for (const e of emojis) {
      preview += `<tg-emoji emoji-id="${e.emoji_id}">${e.fallback}</tg-emoji> <b>${escapeHtml(e.name)}</b>\n`;
      preview += `<code>[emoji:${e.emoji_id}]${e.fallback}</code>\n\n`;
    }

    try {
      await bot.editMessageText(preview, {
        chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: adminEmojiLibraryKb(emojis),
      });
    } catch (e) {
      // Edit failed - delete & send new
      try { await bot.deleteMessage(chatId, msgId); } catch (e2) {}
      await bot.sendMessage(chatId, preview, { parse_mode: 'HTML', reply_markup: adminEmojiLibraryKb(emojis) });
    }
    return;
  }

  if (data === 'admin_emoji_add') {
    session.set(userId, States.ADMIN_EMOJI_ADD, {});
    await bot.editMessageText(
      `➕ <b>Add Emoji to Library</b>\n\n` +
      `Send the emoji info in this format:\n\n` +
      `<code>name|EMOJI_ID|fallback_emoji</code>\n\n` +
      `<b>Example:</b>\n` +
      `<code>fire|5368324170671202286|🔥</code>\n` +
      `<code>gift|5345783234567890123|🎁</code>\n\n` +
      `<b>Tips:</b>\n` +
      `• <b>name</b>: short label (no spaces)\n` +
      `• <b>EMOJI_ID</b>: numeric ID from @emojiidbot\n` +
      `• <b>fallback</b>: emoji shown to non-Premium users`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Cancel', callback_data: 'admin_emojis' }]] } }
    );
    return;
  }

  if (/^admin_emoji_view_\d+$/.test(data)) {
    const emojiId = parseInt(data.split('_').pop(), 10);
    const emoji = db.getEmojiById(emojiId);
    if (!emoji) { await answer('Not found'); return; }
    await bot.sendMessage(
      chatId,
      `🎨 <b>${escapeHtml(emoji.name)}</b>\n\n` +
      `Preview: <tg-emoji emoji-id="${emoji.emoji_id}">${emoji.fallback}</tg-emoji>\n\n` +
      `Copy this and paste anywhere:\n` +
      `<code>[emoji:${emoji.emoji_id}]${emoji.fallback}</code>`,
      { parse_mode: 'HTML' }
    );
    await answer('Copied below ⬆');
    return;
  }

  if (/^admin_emoji_del_\d+$/.test(data)) {
    const emojiId = parseInt(data.split('_').pop(), 10);
    db.deleteEmoji(emojiId);
    await answer('✅ Deleted');
    // Refresh library view
    const emojis = db.getAllEmojis();
    if (!emojis.length) {
      await bot.editMessageText(
        `🎨 <b>Emoji Library</b>\n\n📭 Empty.`,
        { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [
            [{ text: '➕ Add New Emoji', callback_data: 'admin_emoji_add' }],
            [{ text: '🔙 Back', callback_data: 'admin_panel' }],
          ] } }
      );
      return;
    }
    let preview = `🎨 <b>Emoji Library</b> (${emojis.length} emoji)\n\n`;
    for (const e of emojis) {
      preview += `<tg-emoji emoji-id="${e.emoji_id}">${e.fallback}</tg-emoji> <b>${escapeHtml(e.name)}</b>\n`;
      preview += `<code>[emoji:${e.emoji_id}]${e.fallback}</code>\n\n`;
    }
    await bot.editMessageText(preview, {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
      reply_markup: adminEmojiLibraryKb(emojis),
    });
    return;
  }

  // ── Refund Requests Panel ─────────────────────────────────────────
  if (data === 'admin_refund_requests') {
    const requests = db.getAllRefundRequests();
    const pending = requests.filter(r => r.status === 'pending');

    let txt = `🔄 <b>Refund Requests</b>\n\n`;
    txt += `⏳ Pending: <b>${pending.length}</b>\n`;
    txt += `Total: ${requests.length}\n\n`;

    const statusEmoji = { pending: '⏳', approved: '✅', rejected: '❌' };
    if (!requests.length) {
      txt += `No refund requests yet.`;
    } else {
      txt += `<b>Recent requests:</b>\n`;
      for (const r of requests.slice(0, 10)) {
        const emoji = statusEmoji[r.status] || '🔄';
        const name = r.username ? `@${r.username}` : (r.first_name || `User ${r.user_id}`);
        txt += `\n${emoji} #${r.id} · ${escapeHtml(name)} · ${(r.total_price || 0)}$`;
      }
    }

    const rows = pending.slice(0, 10).map(r => {
      const name = r.username ? `@${r.username}` : (r.first_name || `User ${r.user_id}`);
      return [{ text: `⏳ #${r.id} · ${name.slice(0, 20)}`, callback_data: `admin_refund_view_${r.id}` }];
    });
    rows.push([{ text: '🔙 Back', callback_data: 'admin_panel' }]);

    try {
      await bot.editMessageText(txt, { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } });
    } catch (e) {
      try { await bot.deleteMessage(chatId, msgId); } catch (e2) {}
      await bot.sendMessage(chatId, txt, { parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } });
    }
    return;
  }

  if (/^admin_refund_view_\d+$/.test(data)) {
    const refundId = parseInt(data.split('_').pop(), 10);
    const r = db.getRefundRequestById(refundId);
    if (!r) { await answer('Not found'); return; }
    const user = db.getUser(r.user_id);
    const name = user?.username || user?.first_name || `User ${r.user_id}`;

    const statusEmoji = { pending: '⏳', approved: '✅', rejected: '❌' };
    let txt =
      `🔄 <b>Refund Request #${r.id}</b>\n\n` +
      `👤 <b>User:</b> ${escapeHtml(name)} (<code>${r.user_id}</code>)\n` +
      `💰 <b>Wallet:</b> ${formatPrice(user?.balance || 0)}\n\n` +
      `📦 <b>Order #${r.order_id}</b>\n` +
      `🛒 ${escapeHtml(r.product_title || 'Unknown')}\n` +
      `💵 <b>Order Total:</b> ${formatPrice(r.total_price || 0)}\n` +
      `📅 Order date: ${(r.order_date || '').slice(0, 16)}\n\n` +
      `📝 <b>Customer Reason:</b>\n${escapeHtml(r.reason || '(no reason)')}\n`;

    if (r.affected_account) {
      txt += `\n🔑 <b>Affected Account:</b>\n<code>${escapeHtml(r.affected_account)}</code>\n`;
    }
    if (r.refund_method) {
      txt += `\n💳 <b>Customer wants:</b> ${r.refund_method}`;
      if (r.crypto_network) txt += ` (${r.crypto_network})`;
      txt += `\n`;
    }
    if (r.wallet_address) {
      txt += `📍 <b>Refund address:</b>\n<code>${escapeHtml(r.wallet_address)}</code>\n`;
    }

    txt += `\n📊 Status: ${statusEmoji[r.status]} <b>${r.status.toUpperCase()}</b>\n`;
    txt += `📅 Requested: ${(r.created_at || '').slice(0, 16)}`;

    if (r.status !== 'pending') {
      txt += `\n📅 Resolved: ${(r.resolved_at || '').slice(0, 16)}`;
      if (r.admin_note) txt += `\n📝 Admin note: ${escapeHtml(r.admin_note)}`;
      if (r.amount) txt += `\n💵 Refunded: ${formatPrice(r.amount)}`;
    }

    if (r.photo_file_id) {
      txt += `\n\n📸 <i>Customer attached a screenshot — see below.</i>`;
    }

    // ── Warranty-based suggested amount ──────────────────────────────
    let suggestedAmount = null;
    let warrantyInfo = '';
    try {
      const order = db.getOrder(r.order_id);
      if (order) {
        const product = db.getProduct(order.product_id);
        const warranty = product?.warranty || '';
        const m = warranty.match(/(\d+)\s*(day|d|month|m|year|y)/i);
        if (m) {
          const num = parseInt(m[1], 10);
          const unit = m[2].toLowerCase();
          const totalDays = unit.startsWith('d') ? num : (unit.startsWith('m') ? num * 30 : num * 365);
          const orderDateStr = (order.paid_at || order.created_at || '').replace(' ', 'T');
          const orderDate = new Date(orderDateStr + (orderDateStr.endsWith('Z') ? '' : 'Z'));
          const now = new Date();
          const elapsedDays = Math.max(0, Math.floor((now - orderDate) / (24 * 3600 * 1000)));
          const remainingDays = Math.max(0, totalDays - elapsedDays);
          const ratio = totalDays > 0 ? (remainingDays / totalDays) : 0;
          suggestedAmount = Number((Number(r.total_price) * ratio).toFixed(2));
          warrantyInfo =
            `\n\n🛡 <b>Warranty Analysis:</b>\n` +
            `   Total: ${totalDays} day(s)\n` +
            `   Elapsed: ${elapsedDays} day(s)\n` +
            `   Remaining: ${remainingDays} day(s)\n` +
            `   💡 <b>Suggested refund:</b> ${formatPrice(suggestedAmount)} (${Math.round(ratio * 100)}%)`;
        }
      }
    } catch (e) {
      logger.warn(`Warranty calc failed: ${e.message}`);
    }
    txt += warrantyInfo;

    const kb = { inline_keyboard: [] };
    if (r.status === 'pending') {
      if (suggestedAmount !== null && suggestedAmount > 0 && suggestedAmount < Number(r.total_price)) {
        kb.inline_keyboard.push([{
          text: `💡 Auto-Refund ${formatPrice(suggestedAmount)} (warranty-based)`,
          callback_data: `admin_refund_auto_${r.id}`,
        }]);
      }
      kb.inline_keyboard.push([{ text: `✅ Approve FULL (${formatPrice(r.total_price || 0)})`, callback_data: `admin_refund_full_${r.id}` }]);
      kb.inline_keyboard.push([{ text: '💵 Approve CUSTOM Amount', callback_data: `admin_refund_custom_${r.id}` }]);
      kb.inline_keyboard.push([{ text: '❌ Reject', callback_data: `admin_refund_reject_${r.id}` }]);
    }
    kb.inline_keyboard.push([{ text: '🔙 Back', callback_data: 'admin_refund_requests' }]);

    try {
      try { await bot.deleteMessage(chatId, msgId); } catch (e) {}
      // Send photo first if exists
      if (r.photo_file_id) {
        try { await bot.sendPhoto(chatId, r.photo_file_id, { caption: '📸 Customer screenshot' }); } catch (e) {}
      }
      await bot.sendMessage(chatId, txt, { parse_mode: 'HTML', reply_markup: kb });
    } catch (e) {
      await bot.sendMessage(chatId, txt, { parse_mode: 'HTML', reply_markup: kb });
    }
    return;
  }

  // Approve FULL — pay full order_total to the customer's chosen method
  if (/^admin_refund_full_\d+$/.test(data)) {
    const refundId = parseInt(data.split('_').pop(), 10);
    const r = db.getRefundRequestById(refundId);
    if (!r || r.status !== 'pending') { await answer('❌ Already resolved'); return; }
    await processRefundApproval(bot, chatId, msgId, r, Number(r.total_price) || 0);
    return;
  }

  // Warranty-based auto-refund — ask confirmation first
  if (/^admin_refund_auto_\d+$/.test(data)) {
    const refundId = parseInt(data.split('_').pop(), 10);
    const r = db.getRefundRequestById(refundId);
    if (!r || r.status !== 'pending') { await answer('❌ Already resolved'); return; }

    // Recompute suggested amount
    let suggestedAmount = 0;
    let breakdown = '';
    try {
      const order = db.getOrder(r.order_id);
      const product = db.getProduct(order.product_id);
      const warranty = product?.warranty || '';
      const m = warranty.match(/(\d+)\s*(day|d|month|m|year|y)/i);
      if (m) {
        const num = parseInt(m[1], 10);
        const unit = m[2].toLowerCase();
        const totalDays = unit.startsWith('d') ? num : (unit.startsWith('m') ? num * 30 : num * 365);
        const orderDateStr = (order.paid_at || order.created_at || '').replace(' ', 'T');
        const orderDate = new Date(orderDateStr + (orderDateStr.endsWith('Z') ? '' : 'Z'));
        const elapsedDays = Math.max(0, Math.floor((new Date() - orderDate) / (24 * 3600 * 1000)));
        const remainingDays = Math.max(0, totalDays - elapsedDays);
        const ratio = totalDays > 0 ? (remainingDays / totalDays) : 0;
        suggestedAmount = Number((Number(r.total_price) * ratio).toFixed(2));
        breakdown =
          `🛡 Warranty: ${totalDays} days\n` +
          `⏰ Elapsed: ${elapsedDays} days\n` +
          `✨ Remaining: ${remainingDays} days (${Math.round(ratio * 100)}%)\n\n` +
          `💰 Order total: ${formatPrice(r.total_price)}\n` +
          `📐 Formula: ${remainingDays}/${totalDays} × ${formatPrice(r.total_price)}\n` +
          `= <b>${formatPrice(suggestedAmount)}</b>`;
      }
    } catch (e) {}

    if (suggestedAmount <= 0) {
      await answer('❌ Could not calculate (no warranty period)');
      return;
    }

    await bot.editMessageText(
      `💡 <b>Auto-Refund Calculation</b>\n\n` +
      breakdown + `\n\n` +
      `Do you want to refund <b>${formatPrice(suggestedAmount)}</b> to the customer?`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: `✅ Yes, refund ${formatPrice(suggestedAmount)}`, callback_data: `admin_refund_auto_confirm_${refundId}_${Math.round(suggestedAmount * 100)}` }],
          [{ text: '🔙 No, go back', callback_data: `admin_refund_view_${refundId}` }],
        ] } }
    );
    return;
  }

  // Confirm warranty-based auto-refund: callback data has amount in cents
  if (/^admin_refund_auto_confirm_\d+_\d+$/.test(data)) {
    const parts = data.split('_');
    const refundId = parseInt(parts[4], 10);
    const cents = parseInt(parts[5], 10);
    const amount = cents / 100;
    const r = db.getRefundRequestById(refundId);
    if (!r || r.status !== 'pending') { await answer('❌ Already resolved'); return; }
    await processRefundApproval(bot, chatId, msgId, r, amount);
    return;
  }

  // Approve CUSTOM amount
  if (/^admin_refund_custom_\d+$/.test(data)) {
    const refundId = parseInt(data.split('_').pop(), 10);
    const r = db.getRefundRequestById(refundId);
    if (!r) { await answer('Not found'); return; }
    session.set(userId, States.ADMIN_REFUND_AMOUNT, { refundId });
    await bot.editMessageText(
      `💵 <b>Custom Refund Amount</b>\n\n` +
      `Order total: ${formatPrice(r.total_price || 0)}\n\n` +
      `Send the amount you want to refund (e.g. <code>2.50</code>):`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: `admin_refund_view_${refundId}` }]] } }
    );
    return;
  }

  // Approve refund → wallet
  if (/^admin_refund_approve_wallet_\d+$/.test(data)) {
    const refundId = parseInt(data.split('_').pop(), 10);
    const r = db.getRefundRequestById(refundId);
    if (!r || r.status !== 'pending') { await answer('❌ Already resolved'); return; }
    const amount = Number(r.total_price) || 0;

    // Add to wallet
    db.updateBalance(r.user_id, amount);
    db.addTransaction({
      userId: r.user_id, type: 'refund', amount: amount,
      description: `Refund for order #${r.order_id}`,
      refId: `refund_${refundId}`, orderId: r.order_id,
    });
    db.updateRefundRequest(refundId, 'approved', `Refunded to wallet: ${amount}$`, amount, 'wallet');

    try {
      await bot.sendMessage(r.user_id,
        `✅ <b>Your Refund Has Been Approved!</b>\n\n` +
        `🆔 Refund #${r.id}\n` +
        `📦 Order #${r.order_id}\n` +
        `💵 Refunded: <b>${formatPrice(amount)}</b>\n` +
        `💳 Method: Wallet\n\n` +
        `Your wallet balance has been updated.`,
        { parse_mode: 'HTML' }
      );
    } catch (e) {}

    await answer('✅ Refund approved');
    await bot.editMessageText(
      `✅ Refund #${refundId} approved and credited to wallet.`,
      { chat_id: chatId, message_id: msgId,
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'admin_refund_requests' }]] } }
    );
    return;
  }

  // Approve refund → USDT (mark as approved, admin sends manually)
  if (/^admin_refund_approve_usdt_\d+$/.test(data)) {
    const refundId = parseInt(data.split('_').pop(), 10);
    const r = db.getRefundRequestById(refundId);
    if (!r || r.status !== 'pending') { await answer('❌ Already resolved'); return; }
    const amount = Number(r.total_price) || 0;
    db.updateRefundRequest(refundId, 'approved', `Refunded ${amount}$ via USDT (manual transfer)`, amount, 'usdt');

    try {
      await bot.sendMessage(r.user_id,
        `✅ <b>Your Refund Has Been Approved!</b>\n\n` +
        `🆔 Refund #${r.id}\n` +
        `📦 Order #${r.order_id}\n` +
        `💵 Amount: <b>${formatPrice(amount)}</b>\n` +
        `💳 Method: USDT (manual transfer)\n\n` +
        `Our team will contact you for your USDT address.`,
        { parse_mode: 'HTML' }
      );
    } catch (e) {}

    await answer('✅ Approved (USDT)');
    await bot.editMessageText(
      `✅ Refund #${refundId} approved for USDT transfer.\n\n` +
      `📝 <b>Remember:</b> Contact the user via Support to get their USDT address.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'admin_refund_requests' }]] } }
    );
    return;
  }

  if (/^admin_refund_reject_\d+$/.test(data)) {
    const refundId = parseInt(data.split('_').pop(), 10);
    const r = db.getRefundRequestById(refundId);
    if (!r || r.status !== 'pending') { await answer('❌ Already resolved'); return; }
    db.updateRefundRequest(refundId, 'rejected', 'Rejected by admin', 0, null);

    try {
      await bot.sendMessage(r.user_id,
        `❌ <b>Refund Request Rejected</b>\n\n` +
        `🆔 Refund #${r.id}\n` +
        `📦 Order #${r.order_id}\n\n` +
        `If you believe this is a mistake, please contact support.`,
        { parse_mode: 'HTML' }
      );
    } catch (e) {}

    await answer('❌ Rejected');
    await bot.editMessageText(
      `❌ Refund #${refundId} rejected. User notified.`,
      { chat_id: chatId, message_id: msgId,
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'admin_refund_requests' }]] } }
    );
    return;
  }

  // ── Deposit Cutoff Panel ──────────────────────────────────────────
  if (data === 'admin_cutoff') {
    const cutoff = parseInt(db.getSetting('deposit_cutoff_ms', '0'), 10);
    const cutoffDate = cutoff > 0 ? new Date(cutoff).toISOString().replace('T', ' ').slice(0, 19) : 'Not set';
    await bot.editMessageText(
      `🛡️ <b>Deposit Cutoff Protection</b>\n\n` +
      `Current cutoff: <b>${cutoffDate}</b> UTC\n\n` +
      `Any USDT deposit or Binance Pay transfer dated <b>BEFORE</b> this time will be rejected.\n\n` +
      `This prevents fraud where a user reuses an old TXID from before you started the bot.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: '🔄 Reset cutoff to NOW', callback_data: 'admin_cutoff_now' }],
          [{ text: '🔙 Back', callback_data: 'admin_panel' }],
        ] } }
    );
    return;
  }
  if (data === 'admin_cutoff_now') {
    const now = Date.now();
    db.setSetting('deposit_cutoff_ms', String(now));
    await answer('✅ Cutoff updated to NOW');
    await bot.editMessageText(
      `✅ <b>Cutoff Updated</b>\n\n` +
      `New cutoff: <b>${new Date(now).toISOString().replace('T', ' ').slice(0, 19)}</b> UTC\n\n` +
      `All deposits before this time will now be rejected.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'admin_panel' }]] } }
    );
    return;
  }

    // ── VIP Control Panel ─────────────────────────────────────────────
  if (data === 'admin_vip_toggle') {
    const broadcastEnabled = db.getSetting('vip_auto_broadcast', '0') === '1';
    const systemEnabled = db.getSetting('vip_system_enabled', '1') === '1';
    const totalVips = db.countVIPs();
    await bot.editMessageText(
      `👑 <b>VIP Control Panel</b>\n\n` +
      `<b>1) VIP System:</b> ${systemEnabled ? '🟢 OPEN' : '🔴 CLOSED'}\n` +
      `<i>${systemEnabled ? 'New users can become VIP' : 'No new VIPs accepted'}</i>\n\n` +
      `<b>2) Auto Broadcast:</b> ${broadcastEnabled ? '🟢 ON' : '🔴 OFF'}\n` +
      `<i>Every 30min posts VIP invite to channel & group</i>\n\n` +
      `📊 <b>Stats:</b>\n` +
      `• Current VIPs: <b>${totalVips}</b>\n` +
      `• VIP Limit: <b>${parseInt(db.getSetting('vip_limit', '1000'), 10).toLocaleString()}</b>\n` +
      `• Slots: <b>${Math.max(0, parseInt(db.getSetting('vip_limit', '1000'), 10) - totalVips)}</b>\n` +
      `• Broadcast Interval: <b>${db.getSetting('vip_broadcast_interval_min', '30')} min</b>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          systemEnabled
            ? [{ text: '🔴 CLOSE VIP System', callback_data: 'admin_vip_system_off' }]
            : [{ text: '🟢 OPEN VIP System', callback_data: 'admin_vip_system_on' }],
          broadcastEnabled
            ? [{ text: '🔴 Turn OFF Broadcast', callback_data: 'admin_vip_off' }]
            : [{ text: '🟢 Turn ON Broadcast', callback_data: 'admin_vip_on' }],
          [{ text: '📢 Post Now', callback_data: 'admin_vip_post_now' }],
          [{ text: '🖼 Set VIP Image', callback_data: 'admin_vip_image' }],
          [{ text: '🔢 Edit VIP Limit', callback_data: 'admin_vip_limit' }],
          [{ text: '⏱ Edit Broadcast Interval', callback_data: 'admin_vip_interval' }],
          [{ text: '🔙 Back', callback_data: 'admin_panel' }],
        ] } }
    );
    return;
  }
  if (data === 'admin_vip_limit') {
    session.set(userId, States.ADMIN_VIP_LIMIT, {});
    const current = parseInt(db.getSetting('vip_limit', '1000'), 10);
    await bot.editMessageText(
      `🔢 <b>Edit VIP Limit</b>\n\n` +
      `Current limit: <b>${current.toLocaleString()}</b>\n\n` +
      `Send the new VIP limit (e.g. <code>2000</code>):\n\n` +
      `<i>This is the maximum number of customers who can become VIP.</i>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Cancel', callback_data: 'admin_vip_toggle' }]] } }
    );
    return;
  }

    if (data === 'admin_vip_interval') {
    session.set(userId, States.ADMIN_VIP_INTERVAL, {});
    const current = db.getSetting('vip_broadcast_interval_min', '30');
    await bot.editMessageText(
      `⏱ <b>Edit Broadcast Interval</b>\n\n` +
      `Current: <b>${current} minutes</b>\n\n` +
      `Send the new interval in minutes (e.g. <code>60</code> for 1 hour, <code>120</code> for 2 hours):\n\n` +
      `<i>Minimum: 5 minutes. Maximum: 1440 (24 hours).</i>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Cancel', callback_data: 'admin_vip_toggle' }]] } }
    );
    return;
  }

    if (data === 'admin_vip_image') {
    session.set(userId, States.ADMIN_VIP_IMAGE, {});
    const currentImg = db.getSetting('vip_image_file_id', '');
    await bot.editMessageText(
      `🖼 <b>Set VIP Broadcast Image</b>\n\n` +
      (currentImg ? '✅ Image is currently set.\n\n' : '❌ No image set yet.\n\n') +
      `Send a photo to use in VIP broadcasts (channel, group, intro).\n\n` +
      `Type <code>clear</code> to remove the image.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'admin_vip_toggle' }]] } }
    );
    return;
  }
  if (data === 'admin_vip_system_on') {
    db.setSetting('vip_system_enabled', '1');
    await answer('🟢 VIP System OPEN');
    return;
  }
  if (data === 'admin_vip_system_off') {
    db.setSetting('vip_system_enabled', '0');
    await answer('🔴 VIP System CLOSED');
    return;
  }
  if (data === 'admin_vip_on') {
    db.setSetting('vip_auto_broadcast', '1');
    await answer('🟢 Auto broadcast ON');
    // Simulate refresh by re-calling
    return await handleAdminCallback(bot, { ...query, data: { ...query.data, data: 'admin_vip_toggle' } });
  }
  if (data === 'admin_vip_off') {
    db.setSetting('vip_auto_broadcast', '0');
    await answer('🔴 Auto broadcast OFF');
    return;
  }
  if (data === 'admin_vip_post_now') {
    await answer('⏳ Posting...');
    const totalVips = db.countVIPs();
    const slotsLeft = Math.max(0, parseInt(db.getSetting('vip_limit', '1000'), 10) - totalVips);
    const botUser = await bot.getMe().catch(() => ({ username: 'YourBot' }));
    const text =
      `👑 <b>VIP FOR LIFE</b> 👑\n\n` +
      `🚨 <b>Important:</b> ⏳ VIP closes at <b>${parseInt(db.getSetting('vip_limit', '1000'), 10).toLocaleString()} customers</b>\n` +
      `📊 Only <b>${slotsLeft} slots remaining</b>\n\n` +
      `Invite only <b>3 friends</b> and unlock VIP <b>forever</b>!\n\n` +
      `🎁 <b>VIP Benefits:</b>\n` +
      `💸 5% discount on every purchase for life\n` +
      `🤝 Earn rewards from your team's purchases\n` +
      `🚀 Early access to new and rare products\n` +
      `⚡️ Priority support and faster replies\n\n` +
      `🔥 Invite <b>3 friends</b> today!`;
    const kb = { inline_keyboard: [
      [{ text: '🚀 Open Bot & Invite Friends', url: `https://t.me/${botUser.username}?start=vip` }],
      [{ text: '👑 Become VIP Now', url: `https://t.me/${botUser.username}?start=vip` }],
    ] };
    const { publishToChannel, publishToGroup } = require('../services/notifications');
    const vipImg = db.getSetting('vip_image_file_id', '');
    if (vipImg) {
      const channelId = db.getSetting('required_channel_id', '');
      const groupId   = db.getSetting('required_group_id', '');
      if (channelId) await bot.sendPhoto(channelId, vipImg, { caption: text, parse_mode: 'HTML', reply_markup: kb }).catch(() => {});
      if (groupId)   await bot.sendPhoto(groupId, vipImg, { caption: text, parse_mode: 'HTML', reply_markup: kb }).catch(() => {});
    } else {
      await publishToChannel(bot, text, kb).catch(() => {});
      await publishToGroup(bot, text, kb).catch(() => {});
    }
    await bot.sendMessage(chatId, '✅ Posted to channel and group.');
    return;
  }

  // ── Maintenance Mode ──────────────────────────────────────────────
  if (data === 'admin_maintenance') {
    const enabled = db.getSetting('maintenance_mode', '0') === '1';
    const msg = db.getSetting('maintenance_message', 'The bot is currently under maintenance. Please try again later.');

    await bot.editMessageText(
      `🚧 <b>Maintenance Mode</b>\n\n` +
      `Current status: ${enabled ? '🔴 <b>ON</b> (bot is locked)' : '🟢 <b>OFF</b> (bot is open)'}\n\n` +
      `<b>When ON:</b>\n` +
      `• Customers cannot buy, top-up, or place orders\n` +
      `• They see your maintenance message\n` +
      `• Admin functions remain working\n\n` +
      `<b>Current message shown to customers:</b>\n` +
      `<i>${escapeHtml(msg)}</i>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          enabled
            ? [{ text: '🟢 Turn OFF Maintenance', callback_data: 'admin_maintenance_off' }]
            : [{ text: '🔴 Turn ON Maintenance', callback_data: 'admin_maintenance_on' }],
          [{ text: '✏️ Edit Message', callback_data: 'admin_maintenance_msg' }],
          [{ text: '🔙 Back', callback_data: 'admin_panel' }],
        ] } }
    );
    return;
  }

  if (data === 'admin_maintenance_on') {
    db.setSetting('maintenance_mode', '1');
    await answer('🔴 Maintenance ON');
    // Refresh view
    const msg = db.getSetting('maintenance_message', 'The bot is currently under maintenance. Please try again later.');
    await bot.editMessageText(
      `🚧 <b>Maintenance Mode</b>\n\n` +
      `Current status: 🔴 <b>ON</b> (bot is locked)\n\n` +
      `Customers see: <i>${escapeHtml(msg)}</i>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: '🟢 Turn OFF Maintenance', callback_data: 'admin_maintenance_off' }],
          [{ text: '✏️ Edit Message', callback_data: 'admin_maintenance_msg' }],
          [{ text: '🔙 Back', callback_data: 'admin_panel' }],
        ] } }
    );
    return;
  }

  if (data === 'admin_maintenance_off') {
    db.setSetting('maintenance_mode', '0');
    await answer('🟢 Maintenance OFF');
    await bot.editMessageText(
      `🚧 <b>Maintenance Mode</b>\n\n` +
      `Current status: 🟢 <b>OFF</b> (bot is open)\n\n` +
      `Bot is fully operational for customers.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: '🔴 Turn ON Maintenance', callback_data: 'admin_maintenance_on' }],
          [{ text: '✏️ Edit Message', callback_data: 'admin_maintenance_msg' }],
          [{ text: '🔙 Back', callback_data: 'admin_panel' }],
        ] } }
    );
    return;
  }

  if (data === 'admin_maintenance_msg') {
    session.set(userId, States.ADMIN_MAINTENANCE_MSG, {});
    await bot.editMessageText(
      `✏️ <b>Edit Maintenance Message</b>\n\n` +
      `Send the new message that customers will see when the bot is in maintenance mode.\n\n` +
      `<i>Current:</i>\n` +
      `${escapeHtml(db.getSetting('maintenance_message', 'The bot is currently under maintenance.'))}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔙 Cancel', callback_data: 'admin_maintenance' }]] } }
    );
    return;
  }

  // ── Refund ────────────────────────────────────────────────────────
  if (data === 'admin_refund') {
    session.set(userId, States.ADMIN_REFUND_ORDER_ID, {});
    await bot.editMessageText(
      '💸 <b>Issue Refund</b>\n\n' +
      'Step 1: Enter the <b>Order ID</b> to refund:',
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }
  if (/^admin_refund_confirm_\d+$/.test(data)) {
    const orderId = parseInt(data.split('_').pop(), 10);
    const sess = session.get(userId);
    const { order, refundEndDate, warrantyDays, daysRemaining, refundAmount } = sess.data;
    session.clear(userId);

    if (!order || refundAmount === undefined) {
      await bot.editMessageText('❌ Refund session expired. Please start again.', {
        chat_id: chatId, message_id: msgId, reply_markup: adminBackKb(),
      });
      return;
    }

    // Credit the user's wallet
    db.updateBalance(order.user_id, refundAmount);
    db.addTransaction({
      userId:      order.user_id,
      type:        'refund',
      amount:      refundAmount,
      description: `Refund for Order #${orderId} — ${daysRemaining}/${warrantyDays} days remaining`,
      refId:       null,
      orderId:     orderId,
    });

    // Save refund record
    db.createRefund({
      orderId,
      userId:        order.user_id,
      productId:     order.product_id,
      originalPrice: order.total_price,
      refundAmount,
      warrantyDays,
      endDate:       refundEndDate,
    });

    // Notify user
    try {
      await bot.sendMessage(
        order.user_id,
        `💸 <b>Refund Issued!</b>\n\n` +
        `📦 Order #${orderId} — ${order.product_title}\n` +
        `⏳ Days remaining: <b>${daysRemaining}</b> / ${warrantyDays}\n` +
        `💰 Refunded: <b>${formatPrice(refundAmount)}</b> → added to your wallet\n\n` +
        `Thank you for your trust! 🙏`,
        { parse_mode: 'HTML' }
      );
    } catch (e) {
      logger.warn(`Could not notify user ${order.user_id} about refund: ${e.message}`);
    }

    await bot.editMessageText(
      `✅ <b>Refund Issued!</b>\n\n` +
      `📦 Order #${orderId}\n` +
      `👤 User: <code>${order.user_id}</code>\n` +
      `💰 Refunded: <b>${formatPrice(refundAmount)}</b>`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }

  // ── Delete single stock item (works for both product_items and legacy stock) ──
  if (/^admin_del_stock_item_[is]_\d+$/.test(data)) {
    if (!isAdmin(userId)) { await rejectNonAdmin(bot, query.id); return; }
    const parts2  = data.split('_');
    const type    = parts2[parts2.length - 2]; // 'i' or 's'
    const itemId  = parseInt(parts2[parts2.length - 1], 10);

    let productId = null;
    let deleted   = false;

    if (type === 'i') {
      // product_items table
      const item = items.getItem(itemId);
      if (item && item.status === 'available') {
        productId = item.product_id;
        const changes = items.deleteItem(itemId);
        deleted = changes > 0;
      }
    } else {
      // legacy stock table
      const stockItem = db.getStockItemById(itemId);
      if (stockItem) {
        productId = stockItem.product_id;
        db.deleteStockItem(itemId);
        deleted = true;
      }
    }

    if (!deleted || !productId) {
      await answer('❌ Item not found or already deleted.');
      return;
    }

    // Decrease stock_quantity by 1
    db.adjustStockQuantity(productId, -1);
    const product = db.getProduct(productId);

    // Get remaining items (both types)
    const remainingItems  = items.getAllAvailable(productId);
    const remainingLegacy = db.getStockItems(productId);
    const remaining = [
      ...remainingItems.map((it) => ({ id: it.id, content: it.raw_content, type: 'item' })),
      ...remainingLegacy.map((it) => ({ id: it.id, content: it.content, type: 'stock' })),
    ];

    await answer('✅ Item deleted');

    if (remaining.length === 0) {
      await bot.editMessageText(
        `✅ <b>Item deleted.</b>\n\n📦 ${product.title}\n📊 No more stock items.`,
        { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: backToProductEditKb(productId) }
      );
    } else {
      // Build new keyboard with remaining items
      const rows = remaining.slice(0, 20).map((it) => {
        const preview = String(it.content || '').slice(0, 30);
        const prefix  = it.type === 'item' ? 'i' : 's';
        return [{ text: `🗑 #${it.id}: ${preview}`, callback_data: `admin_del_stock_item_${prefix}_${it.id}` }];
      });
      rows.push([{ text: '🔙 Back to Product', callback_data: `admin_edit_p_${productId}` }]);

      await bot.editMessageText(
        `✅ <b>Item deleted.</b> ${remaining.length} item(s) remaining.\n\n` +
        `Select another item to delete:`,
        { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } }
      );
    }
    return;
  }

  // ── Support tickets ───────────────────────────────────────────────
  if (data === 'admin_tickets') {
    const tickets = db.getOpenTickets();
    if (!tickets.length) {
      await bot.editMessageText('🎫 <b>No open tickets.</b>', {
        chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb(),
      });
      return;
    }
    await bot.editMessageText(`🎫 <b>Open Tickets</b> (${tickets.length})`, {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminTicketsKb(tickets),
    });
    return;
  }
  if (/^admin_ticket_\d+$/.test(data)) {
    const ticketId = parseInt(data.split('_').pop(), 10);
    const ticket   = db.getTicket(ticketId);
    if (!ticket) { await answer('❌ Not found.'); return; }
    await bot.editMessageText(
      `🎫 <b>Ticket #${ticketId}</b>\n\n👤 User: <code>${ticket.user_id}</code>\n📅 ${(ticket.created_at || '').slice(0, 16)}\n\n📝 <b>Message:</b>\n${ticket.message}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminTicketActionsKb(ticketId) }
    );
    return;
  }
  if (/^admin_reply_ticket_\d+$/.test(data)) {
    const ticketId = parseInt(data.split('_').pop(), 10);
    session.set(userId, States.ADMIN_REPLY_TICKET, { replyTicketId: ticketId });
    await bot.editMessageText(`✉️ <b>Reply to Ticket #${ticketId}</b>\n\nEnter your reply:`, {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb(),
    });
    return;
  }

  // ── Settings ──────────────────────────────────────────────────────
  if (data === 'admin_settings') {
    await bot.editMessageText('⚙️ <b>Settings</b>\n\nSelect a setting to edit:', {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminSettingsKb(),
    });
    return;
  }
  if (/^admin_setting_/.test(data)) {
    const key     = data.replace('admin_setting_', '');
    const current = db.getSetting(key);
    session.set(userId, States.ADMIN_SETTING_VALUE, { settingKey: key });
    await bot.editMessageText(
      `⚙️ <b>Edit: ${key}</b>\n\nCurrent: <code>${current || '(empty)'}</code>\n\nEnter new value:`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }

  // ── Announcement ──────────────────────────────────────────────────
  if (data === 'admin_announcement') {
    session.set(userId, States.ADMIN_ANN_MSG, {});
    await bot.editMessageText(
      '📢 <b>Announcement</b>\n\nWrite your announcement.\n\n' +
      '<b>Formatting:</b>\n' +
      '• HTML: <code>&lt;b&gt;bold&lt;/b&gt;</code>, <code>&lt;i&gt;italic&lt;/i&gt;</code>\n' +
      '• Premium Emoji: <code>[emoji:ID]</code> or use 🎨 button below\n\n' +
      '💡 Get IDs from @emojiidbot',
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: '🎨 Choose Emoji from Library', callback_data: 'admin_emoji_picker' }],
          [{ text: '🔙 Back', callback_data: 'admin_panel' }],
        ] } }
    );
    return;
  }
  if (data === 'ann_btn_skip') {
    const sessData = session.get(userId).data;
    session.set(userId, States.ADMIN_ANN_TARGET, { annText: sessData.annText });
    await bot.editMessageText(
      `📢 Where to send the announcement?`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: announcementTargetKb() }
    );
    return;
  }
  if (data === 'ann_btn_product') {
    session.set(userId, States.ADMIN_ANN_BUTTON_TEXT, session.get(userId).data);
    await bot.editMessageText(
      `🛒 <b>Add Buy Button</b>\n\nSend the button text and the product ID separated by <code>|</code>:\n\n` +
      `<b>Format:</b> <code>Button Text|PRODUCT_ID</code>\n\n` +
      `<b>Example:</b> <code>🛒 Buy Now|5</code>\n\n` +
      `Get product IDs from /admin → ✏️ Edit Product.`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'admin_panel' }]] } }
    );
    return;
  }

  if (/^ann_(channel|users|both)$/.test(data)) {
    const choice  = data.split('_')[1];
    const sessData = session.get(userId).data;
    const rawText = sessData.annText || '';
    const annText = expandPremiumEmojis(rawText);
    const annButton = sessData.annButton || null; // { text, callback or product_id }
    session.clear(userId);

    // Build reply markup if announcement button was set
    let annKb = undefined;
    if (annButton) {
      if (annButton.product_id) {
        // Buy button - opens the product
        const botUser = await bot.getMe().catch(() => ({ username: '' }));
        annKb = { inline_keyboard: [
          [{ text: annButton.text, url: `https://t.me/${botUser.username}?start=p_${annButton.product_id}` }],
        ] };
      } else if (annButton.url) {
        annKb = { inline_keyboard: [[{ text: annButton.text, url: annButton.url }]] };
      }
    }

    const results = [];
    if (choice !== 'users') {
      const okChannel = await publishToChannel(bot, annText, annKb);
      results.push(`📢 Channel: ${okChannel ? '✅' : '❌'}`);
      const okGroup = await publishToGroup(bot, annText, annKb);
      results.push(`💬 Group: ${okGroup ? '✅' : '❌'}`);
    }
    if (choice !== 'channel') {
      const { sent, failed } = await broadcastToUsers(bot, annText, annKb);
      results.push(`👥 Bot Users: ${sent} sent, ${failed} failed`);
    }
    await bot.editMessageText(`✅ <b>Announcement Sent!</b>\n\n${results.join('\n')}`, {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb(),
    });
    return;
  }

  // ── Notification targets ──────────────────────────────────────────
  if (/^notif_(product|stock)_(channel|both|skip)$/.test(data)) {
    const [, type, choice] = data.match(/^notif_(product|stock)_(channel|both|skip)$/);
    const pending = pendingNotifs.get(userId);
    pendingNotifs.delete(userId);

    if (!pending || choice === 'skip') {
      await bot.editMessageText('🚫 Notification skipped.', {
        chat_id: chatId, message_id: msgId, reply_markup: adminBackKb(),
      });
      return;
    }

    const product = db.getProduct(pending.productId);
    const text    = type === 'product'
      ? buildNewProductText(product)
      : buildStockUpdateText(product, pending.added);

    const results = [];
    const okChannel = await publishToChannel(bot, text);
    results.push(`📢 Channel: ${okChannel ? '✅' : '❌'}`);
    const okGroup = await publishToGroup(bot, text);
    results.push(`💬 Group: ${okGroup ? '✅' : '❌'}`);
    if (choice === 'both') {
      const { sent, failed } = await broadcastToUsers(bot, text);
      results.push(`👥 Bot Users: ${sent} sent, ${failed} failed`);
    }

    await bot.editMessageText(
      `✅ <b>Notification Sent!</b>\n\n${results.join('\n')}`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }

  // ── Manual balance management (Add / Remove) ─────────────────────
  if (data === 'admin_add_balance') {
    session.set(userId, States.ADMIN_BALANCE_USER_ID, { balanceOp: 'add' });
    await bot.editMessageText(
      '➕ <b>Add User Balance</b>\n\n' +
      'Send the customer\'s <b>Telegram ID</b> or <b>@username</b>:',
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }
  if (data === 'admin_remove_balance') {
    session.set(userId, States.ADMIN_BALANCE_USER_ID, { balanceOp: 'remove' });
    await bot.editMessageText(
      '➖ <b>Remove User Balance</b>\n\n' +
      'Send the customer\'s <b>Telegram ID</b> or <b>@username</b>:',
      { chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: adminBackKb() }
    );
    return;
  }
}


// ── Process refund approval with given amount ─────────────────────────────────
async function processRefundApproval(bot, chatId, msgId, r, amount) {
  const method = r.refund_method || 'wallet';
  const orderId = r.order_id;
  let methodLabel = method;
  let extraInfo = '';

  if (method === 'wallet') {
    db.updateBalance(r.user_id, amount);
    db.addTransaction({
      userId: r.user_id, type: 'refund', amount: amount,
      description: `Refund for order #${orderId}`,
      refId: `refund_${r.id}`, orderId: orderId,
    });
    methodLabel = '💰 Wallet (credited automatically)';
    logger.info(`Refund #${r.id}: credited ${amount} to user ${r.user_id} wallet`);
  } else if (method === 'binance') {
    methodLabel = '🟡 Binance Pay';
    extraInfo = `\n\n⚠️ <b>Manual action needed:</b>\nSend ${formatPrice(amount)} via Binance Pay to: <code>${r.wallet_address}</code>`;
  } else if (method === 'crypto') {
    methodLabel = `💎 ${r.crypto_network} USDT`;
    extraInfo = `\n\n⚠️ <b>Manual action needed:</b>\nSend ${formatPrice(amount)} USDT (${r.crypto_network}) to: <code>${r.wallet_address}</code>`;
  }

  db.updateRefundRequest(r.id, 'approved',
    method === 'wallet' ? `Refunded ${amount} to wallet` : `Approved ${amount} for ${method} transfer`,
    amount, method);

  // Notify user
  try {
    await bot.sendMessage(r.user_id,
      `✅ <b>Your Refund Has Been Approved!</b>\n\n` +
      `🆔 Refund #${r.id}\n` +
      `📦 Order #${orderId}\n` +
      `💵 Refunded: <b>${formatPrice(amount)}</b>\n` +
      `💳 Method: ${methodLabel}`,
      { parse_mode: 'HTML' }
    );
  } catch (e) {
    logger.warn(`Refund notify failed: ${e.message}`);
  }

  // Edit/send confirmation message
  const confirmText =
    `✅ Refund #${r.id} approved.\n\n💵 ${formatPrice(amount)} via ${methodLabel}${extraInfo}`;
  const kb = { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'admin_refund_requests' }]] };

  try {
    await bot.editMessageText(confirmText, {
      chat_id: chatId, message_id: msgId, parse_mode: 'HTML', reply_markup: kb,
    });
  } catch (e) {
    try { await bot.deleteMessage(chatId, msgId); } catch (e2) {}
    await bot.sendMessage(chatId, confirmText, { parse_mode: 'HTML', reply_markup: kb });
  }
}

module.exports = {
  isAdmin,
  showAdminPanel,
  startAddProduct,
  handleAdminText,
  handleAdminPhoto,
  handleAdminCallback,
};
