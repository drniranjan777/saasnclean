const { sequelize } = require('../config/db');
const { Withdrawal } = require('../models/finance.model');
const { toPaise } = require('../utils/money');
const { getSettings, lockBalance, postGroup, finError } = require('./settlement.service');

// Payout state machine:
//   requested → reserved → approved → paid        (happy path)
//                   reserved/approved → rejected   (release funds)
//                   approved → failed              (release funds)
//                   paid → reversed                (claw back)
//
// Maker-checker: the admin who approves must differ from the requester. The actual money
// movement (mark-paid) is GATED behind platform_finance_settings.payouts_enabled and only
// ever records a manual payout reference — it never calls a payment gateway.

/** A vendor (or admin on their behalf) requests a payout; the amount is reserved. */
const requestWithdrawal = async ({ vendorId, amountRupees, requestedBy, idempotencyKey = null, note = null }) => sequelize.transaction(async (t) => {
  if (idempotencyKey) {
    const dup = await Withdrawal.findOne({ where: { idempotencyKey }, transaction: t });
    if (dup) return { withdrawal: dup, duplicate: true };
  }
  const settings = await getSettings(t);
  const amountPaise = toPaise(amountRupees);
  if (!(amountPaise > 0)) throw finError(422, 'Amount must be more than zero');
  if (amountPaise < Number(settings.minWithdrawalPaise)) {
    throw finError(400, `Minimum withdrawal is ₹${(Number(settings.minWithdrawalPaise) / 100).toFixed(2)}`);
  }

  const balance = await lockBalance(vendorId, t);
  if (amountPaise > balance.availablePaise) throw finError(400, 'Amount exceeds the available balance');

  balance.availablePaise -= amountPaise;
  balance.reservedPaise += amountPaise;
  await balance.save({ transaction: t });

  const withdrawal = await Withdrawal.create({
    vendorId, amountPaise, status: 'reserved', requestedBy, idempotencyKey, note,
  }, { transaction: t });
  return { withdrawal, duplicate: false };
});

/** Maker-checker approval: a different admin than the requester. */
const approveWithdrawal = async ({ id, approverId }) => sequelize.transaction(async (t) => {
  const w = await Withdrawal.findByPk(id, { lock: t.LOCK.UPDATE, transaction: t });
  if (!w) throw finError(404, 'Withdrawal not found');
  if (w.status !== 'reserved') throw finError(409, `Cannot approve a ${w.status} withdrawal`);
  if (w.requestedBy && String(w.requestedBy) === String(approverId)) {
    throw finError(403, 'A withdrawal must be approved by someone other than the requester');
  }
  w.status = 'approved';
  w.approvedBy = approverId;
  await w.save({ transaction: t });
  return w;
});

/** Reject a reserved/approved withdrawal and return the funds to available. */
const rejectWithdrawal = async ({ id, approverId, reason }) => sequelize.transaction(async (t) => {
  const w = await Withdrawal.findByPk(id, { lock: t.LOCK.UPDATE, transaction: t });
  if (!w) throw finError(404, 'Withdrawal not found');
  if (!['reserved', 'approved'].includes(w.status)) throw finError(409, `Cannot reject a ${w.status} withdrawal`);
  const balance = await lockBalance(w.vendorId, t);
  balance.reservedPaise -= w.amountPaise;
  balance.availablePaise += w.amountPaise;
  await balance.save({ transaction: t });
  w.status = 'rejected';
  w.approvedBy = approverId;
  w.rejectedReason = reason ? String(reason).slice(0, 255) : 'Rejected';
  await w.save({ transaction: t });
  return w;
});

/**
 * Record that an approved payout was made. GATED: refused unless payouts are enabled, and
 * it never contacts a gateway — the operator supplies the reference of a payout they made
 * through the approved channel (Razorpay Route / bank), which is only available once the
 * account's eligibility, linked-account KYC and contract are in place.
 */
const markPaid = async ({ id, actorId, reference }) => sequelize.transaction(async (t) => {
  const settings = await getSettings(t);
  if (!settings.payoutsEnabled) {
    throw finError(409, 'Payouts are not enabled yet (Razorpay Route eligibility / linked-account KYC / contract pending)');
  }
  if (!reference || !String(reference).trim()) throw finError(422, 'A payout reference is required');

  const w = await Withdrawal.findByPk(id, { lock: t.LOCK.UPDATE, transaction: t });
  if (!w) throw finError(404, 'Withdrawal not found');
  if (w.status !== 'approved') throw finError(409, `Cannot pay a ${w.status} withdrawal`);

  const balance = await lockBalance(w.vendorId, t);
  balance.reservedPaise -= w.amountPaise;
  balance.paidPaise += w.amountPaise;
  await balance.save({ transaction: t });

  // Settle the liability: reduce vendor_payable, cash leaves as payout. Balanced group.
  await postGroup([
    { account: 'vendor_payable', amountPaise: w.amountPaise, note: 'Payout clears vendor payable' },
    { account: 'payout', amountPaise: -w.amountPaise, note: reference },
  ], { vendorId: w.vendorId, withdrawalId: w.id, entryType: 'payout' }, t);

  w.status = 'paid';
  w.payoutReference = String(reference).slice(0, 120);
  w.approvedBy = w.approvedBy || actorId;
  await w.save({ transaction: t });
  return w;
});

/** A payout that failed at the channel: release the funds back to available. */
const failWithdrawal = async ({ id, reason }) => sequelize.transaction(async (t) => {
  const w = await Withdrawal.findByPk(id, { lock: t.LOCK.UPDATE, transaction: t });
  if (!w) throw finError(404, 'Withdrawal not found');
  if (!['approved'].includes(w.status)) throw finError(409, `Cannot fail a ${w.status} withdrawal`);
  const balance = await lockBalance(w.vendorId, t);
  balance.reservedPaise -= w.amountPaise;
  balance.availablePaise += w.amountPaise;
  await balance.save({ transaction: t });
  w.status = 'failed';
  w.rejectedReason = reason ? String(reason).slice(0, 255) : 'Payout failed';
  await w.save({ transaction: t });
  return w;
});

module.exports = { requestWithdrawal, approveWithdrawal, rejectWithdrawal, markPaid, failWithdrawal };
