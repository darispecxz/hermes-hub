ALTER TABLE "OutboxEvent" ADD COLUMN "notificationId" TEXT;
UPDATE "OutboxEvent" SET "notificationId" = "id" WHERE "notificationId" IS NULL;
ALTER TABLE "OutboxEvent" ALTER COLUMN "notificationId" SET NOT NULL;
CREATE UNIQUE INDEX "OutboxEvent_notificationId_key" ON "OutboxEvent"("notificationId");
