'use strict';

/**
 * Express router — handles incoming HTTP traffic.
 *
 * Endpoints:
 *   GET  /health           — uptime probe
 *   GET  /                 — service status
 *   POST /cryptobot/webhook — CryptoBot payment notifications
 *
 * The CryptoBot webhook fires when an invoice transitions to `paid`.
 * We verify the HMAC signature, then credit the user's wallet exactly once
 * (the `cryptobot_invoices.credited` flag is the source of truth).
 */

const express  = require('express');
const cryptobot = require('../services/cryptobot');
const db        = require('../database/queries');
const logger    = require('../utils/logger');

module.exports = function makeRouter(bot) {
  const router = express.Router();

  router.get('/health', (_req, res) => res.json({ status: 'ok' }));
  router.get('/',       (_req, res) => res.json({ service: 'digitrust-bot', status: 'running' }));

  // CryptoBot webhook — must use raw body for signature verification.
  router.post(
    '/cryptobot/webhook',
    express.raw({ type: '*/*' }),
    async (req, res) => {
      const rawBody  = req.body && Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
      const sigHdr   = req.header('crypto-pay-api-signature');

      // Verify HMAC
      if (!cryptobot.verifyWebhookSignature(sigHdr, rawBody)) {
        logger.warn('CryptoBot webhook: invalid signature');
        return res.status(401).json({ ok: false, error: 'bad signature' });
      }

      let payload;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return res.status(400).json({ ok: false, error: 'bad json' });
      }

      // We only care about invoice_paid updates
      if (payload.update_type !== 'invoice_paid') {
        return res.json({ ok: true, ignored: payload.update_type });
      }

      const inv = payload.payload || {};
      const invoiceId = inv.invoice_id;
      const asset     = inv.asset;
      // CryptoBot sends `paid_amount` (after fee) or fall back to `amount`
      const amount    = Number(inv.paid_amount != null ? inv.paid_amount : inv.amount);

      if (!invoiceId || !Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ ok: false, error: 'bad payload' });
      }

      const payloadStr = String(inv.payload || '');

      try {
        // Check if this is a direct order payment (payload = "order:ORDERID:USERID")
        if (payloadStr.startsWith('order:')) {
          const buyHandler = require('./buy');
          const handled = await buyHandler.deliverCryptobotOrder(bot, invoiceId, amount, payloadStr);
          if (handled) {
            // Mark invoice as credited so it's not processed again
            try { db.markCryptobotInvoicePaid(invoiceId); } catch (e) {}
            return res.json({ ok: true });
          }
        }

        // Otherwise treat as wallet top-up
        // New format: payload = "topup:USERID:WANTED_AMOUNT"
        // Old format: payload = "topup:USERID"
        let userId = null;
        let wantedAmount = null;
        let m = payloadStr.match(/^topup:(\d+):([\d.]+)$/);
        if (m) {
          userId = parseInt(m[1], 10);
          wantedAmount = parseFloat(m[2]);
        } else {
          m = payloadStr.match(/^topup:(\d+)$/);
          if (m) userId = parseInt(m[1], 10);
        }

        // If we know what user actually wanted, credit that amount (not the paid amount which includes fee)
        const creditAmount = wantedAmount !== null ? wantedAmount : amount;

        const walletHandler = require('./wallet');
        await walletHandler.creditCryptobotPayment(bot, invoiceId, asset, creditAmount, userId);
      } catch (e) {
        logger.error(`CryptoBot credit error: ${e.message}`);
        return res.status(500).json({ ok: false, error: 'internal' });
      }

      return res.json({ ok: true });
    }
  );

  return router;
};
