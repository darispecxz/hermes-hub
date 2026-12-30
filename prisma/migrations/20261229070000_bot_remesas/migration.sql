
-- CreateTable
CREATE TABLE "ConversationState" (
    "phone" TEXT NOT NULL,
    "step" INTEGER NOT NULL DEFAULT 0,
    "data" JSONB NOT NULL,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConversationState_pkey" PRIMARY KEY ("phone")
);

-- CreateTable
CREATE TABLE "RemittanceLead" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "quoteCode" TEXT,
    "senderFirstNames" TEXT NOT NULL,
    "senderLastNames" TEXT NOT NULL,
    "beneficiaryName" TEXT NOT NULL,
    "beneficiaryBankId" TEXT NOT NULL,
    "beneficiaryBankName" TEXT NOT NULL,
    "beneficiaryAccount" TEXT NOT NULL,
    "amountBob" DECIMAL(18,2),
    "totalBob" DECIMAL(18,2),
    "status" TEXT NOT NULL DEFAULT 'PENDING_AGENT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemittanceLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BotInboxEvent" (
    "externalId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BotInboxEvent_pkey" PRIMARY KEY ("externalId")
);

-- CreateIndex
CREATE INDEX "ConversationState_lastActivityAt_idx" ON "ConversationState"("lastActivityAt");

-- CreateIndex
CREATE INDEX "RemittanceLead_phone_idx" ON "RemittanceLead"("phone");

-- CreateIndex
CREATE INDEX "RemittanceLead_status_idx" ON "RemittanceLead"("status");

-- CreateIndex
CREATE INDEX "BotInboxEvent_receivedAt_idx" ON "BotInboxEvent"("receivedAt");
