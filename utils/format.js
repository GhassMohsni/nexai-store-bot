'use strict';

/** Format price as $X.XX */
const formatPrice = (amount) => `$${Number(amount).toFixed(2)}`;

/**
 * Calculate total order price, applying bulk discount if eligible.
 * Returns { total, unitPrice, discount, discountApplied }
 *
 * @param {object} product - { price, bulk_min_qty, bulk_discount }
 * @param {number} quantity
 */
function calcOrderPrice(product, quantity) {
  const basePrice    = Number(product.price) || 0;
  const bulkMin      = Number(product.bulk_min_qty) || 0;
  const bulkDiscount = Number(product.bulk_discount) || 0; // percentage 0-100

  const eligible = bulkMin > 0 && bulkDiscount > 0 && quantity >= bulkMin;
  const unitPrice = eligible
    ? basePrice * (1 - bulkDiscount / 100)
    : basePrice;
  const total = Number((unitPrice * quantity).toFixed(2));

  return {
    total,
    unitPrice: Number(unitPrice.toFixed(4)),
    discount:  eligible ? bulkDiscount : 0,
    discountApplied: eligible,
  };
}

/**
 * Format referral reward — comma decimal, no dollar sign.
 * e.g. 1.00 → "1,00"  |  0.50 → "0,50"
 */
const formatReward = (amount) => Number(amount).toFixed(2).replace('.', ',');

/** Status emoji for orders */
const statusEmoji = (status) =>
  ({ pending: '⏳', delivered: '✅', cancelled: '❌' }[status] || '❓');

/** Escape HTML special chars for Telegram HTML parse mode */
const escapeHtml = (str) =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/** Truncate string to maxLen chars */
const truncate = (str, maxLen = 30) =>
  str && str.length > maxLen ? str.slice(0, maxLen) + '…' : str || '';


// Convert [emoji:ID] markers to Telegram premium emoji tags.
// Usage:  "[emoji:5368324170671202286]🎉 Welcome!" → animated emoji + "🎉 Welcome!"
// Multiple emojis supported. Fallback emoji is the optional emoji right after the closing ].
function expandPremiumEmojis(text) {
  if (!text) return text;
  // Pattern: [emoji:NUMERIC_ID]optional-fallback-emoji
  return String(text).replace(/\[emoji:(\d+)\](\S?)/g, (match, id, fallback) => {
    const fb = fallback || '🎁';
    return `<tg-emoji emoji-id="${id}">${fb}</tg-emoji>`;
  });
}

module.exports = {
  expandPremiumEmojis, formatPrice, calcOrderPrice, formatReward, statusEmoji, escapeHtml, truncate };
