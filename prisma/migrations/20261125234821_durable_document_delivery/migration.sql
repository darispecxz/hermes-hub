/*
  Warnings:

  - Added the required column `accountCode` to the `Notification` table without a default value. This is not possible if the table is not empty.
  - Added the required column `content` to the `Notification` table without a default value. This is not possible if the table is not empty.
  - Added the required column `correlationId` to the `Notification` table without a default value. This is not possible if the table is not empty.
  - Added the required column `recipient` to the `Notification` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "accountCode" TEXT NOT NULL,
ADD COLUMN     "content" JSONB NOT NULL,
ADD COLUMN     "correlationId" TEXT NOT NULL,
ADD COLUMN     "recipient" TEXT NOT NULL;
