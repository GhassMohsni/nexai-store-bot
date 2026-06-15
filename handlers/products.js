'use strict';

const db = require('../database/queries');
const { productsKb, productDetailKb, backKb, preorderProductsKb, preorderDetailKb } = require('../utils/keyboard');
const { formatPrice, expandPremiumEmojis } = require('../utils/format');

// Safe message updater: tries editMessageText, falls back to delete+send if message was a photo/media
async function safeUpdateMessage(bot, chatId, messageId, text, options = {}) {
  if (!messageId) {
    return bot.sendMessage(chatId, text, options);
  }
  try {
    return await bot.editMessageText(text, { chat_id: chatId, message_id: messageId, ...options });
  } catch (e) {
    // Edit failed (probably original was a photo) - delete and send new
    try { await bot.deleteMessage(chatId, messageId); } catch (e2) {}
    return bot.sendMessage(chatId, text, options);
  }
}

async function showProducts(bot, chatId, messageId = null) {
  const products  = db.getAllActiveProducts();
  const text      = '🛍 <b>Products</b>\n\nSelect a product:';
  const noText    = '📭 No products available yet. Check back soon!';
  const kb = products.length
    ? productsKb(products)
    : { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'back_main' }]] };

  if (messageId) {
    await safeUpdateMessage(bot, chatId, messageId, products.length ? text : noText, {
      parse_mode: 'HTML', reply_markup: kb,
    });
  } else {
    await bot.sendMessage(chatId, products.length ? text : noText, {
      parse_mode: 'HTML', reply_markup: kb,
    });
  }
}

async function showProductDetail(bot, chatId, productId, messageId = null) {
  const product = db.getProduct(productId);
  if (!product) {
    await bot.sendMessage(chatId, '❌ Product not found.');
    return;
  }

  // Use stock_quantity for purchase eligibility
  const stockQty  = product.stock_quantity || 0;
  const stockLine = stockQty > 0
    ? `📦 <b>Stock:</b> ${stockQty}`
    : '❌ <b>Out of Stock</b>';

  const bulkLine = (product.bulk_min_qty > 0 && product.bulk_discount > 0)
    ? `\n🎁 <b>Bulk Discount:</b> Buy ${product.bulk_min_qty}+ and save ${product.bulk_discount}%!`
    : '';

  // Format title with premium emoji if set
  const titleHtml = product.premium_emoji_id
    ? `<tg-emoji emoji-id="${product.premium_emoji_id}">🛍</tg-emoji> <b>${expandPremiumEmojis(product.title)}</b>`
    : `<b>${expandPremiumEmojis(product.title)}</b>`;

  const text =
    `${titleHtml}\n\n` +
    `📝 ${product.description || 'No description.'}\n\n` +
    `🛡 <b>Warranty:</b> ${product.warranty || 'N/A'}\n` +
    `💵 <b>Price:</b> ${formatPrice(product.price)}\n` +
    `${stockLine}\n` +
    `📈 <b>Sold:</b> ${product.sales_count || product.sold_count || 0}` +
    bulkLine;

  const preorderInfo = {
    enabled:   !!product.preorder_enabled,
    available: Math.max(0, (product.preorder_max || 0) - (product.preorder_count || 0)),
  };
  const kb = productDetailKb(productId, stockQty > 0, preorderInfo);

  let photoSent = false;
  if (product.image_file_id) {
    try {
      if (messageId) await bot.deleteMessage(chatId, messageId).catch(() => {});
      await bot.sendPhoto(chatId, product.image_file_id, {
        caption: text, parse_mode: 'HTML', reply_markup: kb,
      });
      photoSent = true;
    } catch (e) {
      // Photo failed (file_id invalid, corrupt, or expired). Fall back to text message.
      // Reset messageId since we may have deleted it
      messageId = null;
    }
  }

  if (photoSent) return;

  if (messageId) {
    await safeUpdateMessage(bot, chatId, messageId, text, { parse_mode: 'HTML', reply_markup: kb });
  } else {
    await bot.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup: kb });
  }
}


// ── Pre-Order Products (separate listing) ─────────────────────────────────────
async function showPreorderProducts(bot, chatId, messageId = null) {
  const products = db.getPreorderEnabledProducts();
  if (!products.length) {
    const text = '🔜 <b>Pre-Orders</b>\n\nNo pre-order products available at the moment.';
    if (messageId) {
      await safeUpdateMessage(bot, chatId, messageId, text, { parse_mode: 'HTML', reply_markup: backKb('back_main') });
    } else {
      await bot.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup: backKb('back_main') });
    }
    return;
  }
  const text =
    '🔜 <b>Pre-Order Products</b>\n\n' +
    'Reserve your spot — pay now, receive when stock arrives.\n\n' +
    'Tap a product to see details:';
  if (messageId) {
    await safeUpdateMessage(bot, chatId, messageId, text, { parse_mode: 'HTML', reply_markup: preorderProductsKb(products) });
  } else {
    await bot.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup: preorderProductsKb(products) });
  }
}

async function showPreorderProductDetail(bot, chatId, productId, messageId = null) {
  const product = db.getProduct(productId);
  if (!product || !product.is_active || !product.preorder_enabled) {
    await bot.sendMessage(chatId, '❌ Pre-order not available for this product.');
    return;
  }
  const remaining = Math.max(0, (product.preorder_max || 0) - (product.preorder_count || 0));
  const preorderTitle = product.premium_emoji_id
    ? `<tg-emoji emoji-id="${product.premium_emoji_id}">🔜</tg-emoji> <b>${expandPremiumEmojis(product.title)}</b>`
    : `🔜 <b>${expandPremiumEmojis(product.title)}</b>`;
  const text =
    `${preorderTitle}\n\n` +
    `${product.description || ''}\n\n` +
    `💵 <b>Price:</b> ${formatPrice(product.price)}\n` +
    `🛡 <b>Warranty:</b> ${product.warranty || 'N/A'}\n` +
    `📦 <b>Available slots:</b> ${remaining} / ${product.preorder_max}\n` +
    `👥 <b>Reserved:</b> ${product.preorder_count || 0}\n\n` +
    `<i>💡 Pay now to reserve your slot. Delivery will be manual once stock arrives.</i>`;

  const kb = preorderDetailKb(productId, remaining);
  let photoSent = false;
  if (product.image_file_id) {
    try {
      if (messageId) {
        await bot.deleteMessage(chatId, messageId).catch(() => {});
      }
      await bot.sendPhoto(chatId, product.image_file_id, { caption: text, parse_mode: 'HTML', reply_markup: kb });
      photoSent = true;
    } catch (e) {
      messageId = null;
    }
  }
  if (photoSent) return;
  if (messageId) {
    await safeUpdateMessage(bot, chatId, messageId, text, { parse_mode: 'HTML', reply_markup: kb });
  } else {
    await bot.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup: kb });
  }
}


module.exports = { showProducts, showProductDetail, showPreorderProducts, showPreorderProductDetail };
