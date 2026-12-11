'use strict';

// Marketplace Phase 4 (additive only): the financial platform.
//
// Adds, on top of the existing per-order payments ledger, the platform money layer:
//   - commission_rules        versioned commission (vendor-specific or platform default)
//   - order_settlements        a per-order snapshot: gross, discount, tax, commission,
//                              fee, vendor payable — the commission rule is snapshotted
//   - ledger_entries           an IMMUTABLE double-entry ledger in integer paise
//                              (each posting group sums to zero)
//   - vendor_balances          pending / available / reserved / paid, per vendor
//   - withdrawals              payout requests with a state machine + maker-checker
//   - platform_finance_settings  hold days, min withdrawal, default commission, and the
//                              payouts_enabled gate (default OFF — Razorpay Route needs
//                              account eligibility, linked-account KYC and contract first)
//
// Nothing here changes existing behaviour: no existing table is altered, and no money is
// moved. Settlement entries are accrued from captured payments; actual payouts stay gated.
module.exports = {
  async up(queryInterface, Sequelize) {
    const { UUID, UUIDV4, BIGINT, DECIMAL, INTEGER, BOOLEAN, STRING, TEXT, DATE } = Sequelize;
    const ts = {
      created_at: { type: DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    };
    const vendorFk = { type: UUID, references: { model: 'vendors', key: 'id' }, onDelete: 'SET NULL' };

    // 1. Commission rules (versioned). vendor_id null = platform default.
    await queryInterface.createTable('commission_rules', {
      id: { type: UUID, defaultValue: UUIDV4, primaryKey: true },
      vendor_id: { ...vendorFk, allowNull: true },
      percent: { type: DECIMAL(5, 2), allowNull: false },
      effective_from: { type: DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      is_active: { type: BOOLEAN, allowNull: false, defaultValue: true },
      created_by: { type: UUID, allowNull: true },
      note: { type: STRING, allowNull: true },
      ...ts,
    });
    await queryInterface.addIndex('commission_rules', ['vendor_id', 'is_active']);

    // 2. Withdrawals (created before ledger_entries, which references it).
    await queryInterface.createTable('withdrawals', {
      id: { type: UUID, defaultValue: UUIDV4, primaryKey: true },
      vendor_id: { type: UUID, allowNull: false, references: { model: 'vendors', key: 'id' }, onDelete: 'RESTRICT' },
      amount_paise: { type: BIGINT, allowNull: false },
      // requested → reserved → approved/rejected → processing → paid/failed/reversed
      status: { type: STRING(20), allowNull: false, defaultValue: 'requested' },
      requested_by: { type: UUID, allowNull: true },
      approved_by: { type: UUID, allowNull: true },
      rejected_reason: { type: STRING, allowNull: true },
      idempotency_key: { type: STRING(80), allowNull: true, unique: true },
      payout_reference: { type: STRING(120), allowNull: true },
      note: { type: TEXT, allowNull: true },
      ...ts,
    });
    await queryInterface.addIndex('withdrawals', ['vendor_id', 'status']);

    // 3. Order settlement snapshots.
    await queryInterface.createTable('order_settlements', {
      id: { type: UUID, defaultValue: UUIDV4, primaryKey: true },
      booking_id: { type: UUID, allowNull: false, unique: true, references: { model: 'bookings', key: 'id' }, onDelete: 'CASCADE' },
      vendor_id: { ...vendorFk, allowNull: true },
      gross_paise: { type: BIGINT, allowNull: false, defaultValue: 0 },
      discount_paise: { type: BIGINT, allowNull: false, defaultValue: 0 },
      tax_paise: { type: BIGINT, allowNull: false, defaultValue: 0 },
      commission_paise: { type: BIGINT, allowNull: false, defaultValue: 0 },
      fee_paise: { type: BIGINT, allowNull: false, defaultValue: 0 },
      vendor_payable_paise: { type: BIGINT, allowNull: false, defaultValue: 0 },
      commission_rule_id: { type: UUID, allowNull: true, references: { model: 'commission_rules', key: 'id' }, onDelete: 'SET NULL' },
      commission_percent: { type: DECIMAL(5, 2), allowNull: true },
      // accrued (in pending) → available (past hold) → settled (paid out) | reversed
      status: { type: STRING(20), allowNull: false, defaultValue: 'accrued' },
      available_at: { type: DATE, allowNull: true },
      ...ts,
    });
    await queryInterface.addIndex('order_settlements', ['vendor_id', 'status']);

    // 4. Immutable double-entry ledger (no updated_at). Signed paise; group sums to 0.
    await queryInterface.createTable('ledger_entries', {
      id: { type: UUID, defaultValue: UUIDV4, primaryKey: true },
      group_id: { type: UUID, allowNull: false },
      vendor_id: { ...vendorFk, allowNull: true },
      booking_id: { type: UUID, allowNull: true, references: { model: 'bookings', key: 'id' }, onDelete: 'SET NULL' },
      withdrawal_id: { type: UUID, allowNull: true, references: { model: 'withdrawals', key: 'id' }, onDelete: 'SET NULL' },
      // cash_clearing | platform_commission | platform_fee | vendor_payable | refund_clearing | cod_clearing | payout
      account: { type: STRING(30), allowNull: false },
      amount_paise: { type: BIGINT, allowNull: false }, // + debit, − credit
      entry_type: { type: STRING(20), allowNull: false }, // settlement | refund | payout | adjustment
      note: { type: STRING, allowNull: true },
      created_at: { type: DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('ledger_entries', ['group_id']);
    await queryInterface.addIndex('ledger_entries', ['vendor_id', 'account']);

    // 5. Vendor balance summary.
    await queryInterface.createTable('vendor_balances', {
      id: { type: UUID, defaultValue: UUIDV4, primaryKey: true },
      vendor_id: { type: UUID, allowNull: false, unique: true, references: { model: 'vendors', key: 'id' }, onDelete: 'CASCADE' },
      pending_paise: { type: BIGINT, allowNull: false, defaultValue: 0 },
      available_paise: { type: BIGINT, allowNull: false, defaultValue: 0 },
      reserved_paise: { type: BIGINT, allowNull: false, defaultValue: 0 },
      paid_paise: { type: BIGINT, allowNull: false, defaultValue: 0 },
      ...ts,
    });

    // 6. Platform finance settings (single row). Payouts OFF until Route is eligible.
    await queryInterface.createTable('platform_finance_settings', {
      id: { type: UUID, defaultValue: UUIDV4, primaryKey: true },
      default_commission_percent: { type: DECIMAL(5, 2), allowNull: false, defaultValue: 10 },
      hold_days: { type: INTEGER, allowNull: false, defaultValue: 7 },
      min_withdrawal_paise: { type: BIGINT, allowNull: false, defaultValue: 10000 },
      reserve_percent: { type: DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      payouts_enabled: { type: BOOLEAN, allowNull: false, defaultValue: false },
      ...ts,
    });
    await queryInterface.sequelize.query(
      `INSERT INTO platform_finance_settings (id, default_commission_percent, hold_days, min_withdrawal_paise, reserve_percent, payouts_enabled, created_at, updated_at)
       VALUES (gen_random_uuid(), 10, 7, 10000, 0, false, NOW(), NOW())`,
    );

    // A platform-default commission rule, so settlement works out of the box.
    await queryInterface.sequelize.query(
      `INSERT INTO commission_rules (id, vendor_id, percent, effective_from, is_active, note, created_at, updated_at)
       VALUES (gen_random_uuid(), NULL, 10, NOW(), true, 'Platform default', NOW(), NOW())`,
    );
  },

  async down(queryInterface) {
    await queryInterface.dropTable('ledger_entries');
    await queryInterface.dropTable('order_settlements');
    await queryInterface.dropTable('withdrawals');
    await queryInterface.dropTable('vendor_balances');
    await queryInterface.dropTable('platform_finance_settings');
    await queryInterface.dropTable('commission_rules');
  },
};
