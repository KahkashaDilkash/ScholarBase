-- Admin usage panels: NetnoKit collect/export log + SynthUsage date window index.
CREATE TYPE "NetnoKitUsageKind" AS ENUM ('COLLECT', 'EXPORT');

CREATE TABLE "NetnoKitUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "NetnoKitUsageKind" NOT NULL,
    "platform" TEXT,
    "provider" TEXT,
    "commentCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NetnoKitUsage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "NetnoKitUsage_userId_createdAt_idx" ON "NetnoKitUsage"("userId", "createdAt" DESC);
CREATE INDEX "NetnoKitUsage_kind_createdAt_idx" ON "NetnoKitUsage"("kind", "createdAt" DESC);
CREATE INDEX "NetnoKitUsage_createdAt_idx" ON "NetnoKitUsage"("createdAt" DESC);

ALTER TABLE "NetnoKitUsage" ADD CONSTRAINT "NetnoKitUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "SynthUsage_dateKey_idx" ON "SynthUsage"("dateKey");
