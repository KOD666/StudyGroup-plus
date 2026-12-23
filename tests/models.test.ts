import { describe, it, expect } from "vitest";
import { users, groups, memberships, assets } from "@/models";
import { getTableColumns } from "drizzle-orm";

describe("Database Models & Schema", () => {
  it("should have expected columns on users table", () => {
    const columns = getTableColumns(users);
    expect(columns.id).toBeDefined();
    expect(columns.clerkId).toBeDefined();
    expect(columns.name).toBeDefined();
    expect(columns.email).toBeDefined();
    expect(columns.avatarUrl).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();
  });

  it("should have expected columns on groups table", () => {
    const columns = getTableColumns(groups);
    expect(columns.id).toBeDefined();
    expect(columns.name).toBeDefined();
    expect(columns.description).toBeDefined();
    expect(columns.code).toBeDefined();
    expect(columns.creatorId).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();
    expect(columns.deletedAt).toBeDefined();
  });

  it("should have expected columns on memberships table", () => {
    const columns = getTableColumns(memberships);
    expect(columns.id).toBeDefined();
    expect(columns.userId).toBeDefined();
    expect(columns.groupId).toBeDefined();
    expect(columns.role).toBeDefined();
    expect(columns.assetAccess).toBeDefined();
    expect(columns.joinedAt).toBeDefined();
  });

  it("should have expected columns on assets table", () => {
    const columns = getTableColumns(assets);
    expect(columns.id).toBeDefined();
    expect(columns.groupId).toBeDefined();
    expect(columns.uploaderId).toBeDefined();
    expect(columns.title).toBeDefined();
    expect(columns.fileType).toBeDefined();
    expect(columns.sizeBytes).toBeDefined();
    expect(columns.r2Key).toBeDefined();
    expect(columns.mimeType).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();
    expect(columns.deletedAt).toBeDefined();
  });

  it("should have expected columns on sessions table", async () => {
    const { sessions } = await import("@/models");
    const columns = getTableColumns(sessions);
    expect(columns.id).toBeDefined();
    expect(columns.groupId).toBeDefined();
    expect(columns.roomName).toBeDefined();
    expect(columns.startedAt).toBeDefined();
    expect(columns.endedAt).toBeDefined();
    expect(columns.chatR2Key).toBeDefined();
    expect(columns.transcriptR2Key).toBeDefined();
    expect(columns.summary).toBeDefined();
    expect(columns.assetId).toBeDefined();
    expect(columns.idempotencyKey).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();
  });
});
