-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "CreditPool" AS ENUM ('AHREFS', 'GENERAL');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "CreditTransactionType" AS ENUM ('GRANT', 'PURCHASE', 'PLAN_BONUS', 'DEDUCT', 'REFUND', 'RESET');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- AlterTable User
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "creditBalance" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "ahrefsCredits" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "ahrefsDailyLimit" INTEGER;

-- AlterTable Tool
ALTER TABLE "Tool" ADD COLUMN IF NOT EXISTS "creditsEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Tool" ADD COLUMN IF NOT EXISTS "creditCostPerAction" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Tool" ADD COLUMN IF NOT EXISTS "includedCredits" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Tool" ADD COLUMN IF NOT EXISTS "dailyCreditLimit" INTEGER;

-- AlterTable Plan
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "includedCredits" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "includedAhrefsCredits" INTEGER NOT NULL DEFAULT 0;

-- CreateTable CreditTransaction
CREATE TABLE IF NOT EXISTS "CreditTransaction" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "toolId" TEXT,
  "pool" "CreditPool" NOT NULL DEFAULT 'AHREFS',
  "type" "CreditTransactionType" NOT NULL,
  "amount" INTEGER NOT NULL,
  "balanceAfter" INTEGER NOT NULL,
  "description" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "CreditTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CreditTransaction_userId_createdAt_idx" ON "CreditTransaction"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "CreditTransaction_userId_pool_createdAt_idx" ON "CreditTransaction"("userId", "pool", "createdAt");
CREATE INDEX IF NOT EXISTS "CreditTransaction_toolId_createdAt_idx" ON "CreditTransaction"("toolId", "createdAt");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "CreditTransaction"
    ADD CONSTRAINT "CreditTransaction_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "CreditTransaction"
    ADD CONSTRAINT "CreditTransaction_toolId_fkey"
    FOREIGN KEY ("toolId") REFERENCES "Tool"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
