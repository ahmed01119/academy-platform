-- Owner decisions 2026-12-31 (expenses, staff accounts). New enum values stand alone: PostgreSQL cannot use a value in
-- the transaction that adds it.
ALTER TYPE "FinancialTransactionType" ADD VALUE IF NOT EXISTS 'STAFF_PAYMENT';
ALTER TYPE "FinancialTransactionType" ADD VALUE IF NOT EXISTS 'EXPENSE_REPAYMENT';
