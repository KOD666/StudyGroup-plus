import { describe, it, expect } from "vitest";
import { getTableName, Table } from "drizzle-orm";
import {
  canAccessAsset,
  canManageAssetAccess,
  getGroupMembership,
  isGroupCreator,
  isGroupMember,
} from "@/lib/permissions";
import { DatabaseInstance } from "@/lib/db";
import { Asset, Group, Membership } from "@/models";

function extractConditionStrings(condition: unknown): string[] {
  const strings: string[] = [];
  const visited = new Set<unknown>();

  function walk(node: unknown) {
    if (!node || typeof node !== "object" || visited.has(node)) return;
    visited.add(node);

    if (
      "value" in node &&
      typeof (node as { value: unknown }).value === "string"
    ) {
      strings.push((node as { value: string }).value);
    }

    if (
      "queryChunks" in node &&
      Array.isArray((node as { queryChunks: unknown[] }).queryChunks)
    ) {
      for (const chunk of (node as { queryChunks: unknown[] }).queryChunks) {
        walk(chunk);
      }
    }

    for (const key of Object.getOwnPropertyNames(node)) {
      if (key === "table" || key === "columns") continue;
      try {
        walk((node as Record<string, unknown>)[key]);
      } catch {
        // ignore getter errors
      }
    }
  }

  walk(condition);
  return strings;
}

// Mock database helper using getTableName and condition-aware filtering
function createMockDb(fixtures: {
  assets?: Asset[];
  groups?: Partial<Group>[];
  memberships?: Membership[];
}): DatabaseInstance {
  const filterRows = (table: Table, joinedTable: Table | null, condition: unknown) => {
    const tableName = getTableName(table);
    const condStrings = extractConditionStrings(condition);

    if (tableName === "assets") {
      return (fixtures.assets ?? []).filter(
        (a) => !a.deletedAt && (condStrings.length ? condStrings.includes(a.id) : true)
      );
    }
    if (tableName === "groups") {
      return (fixtures.groups ?? []).filter(
        (g) => !g.deletedAt && (g.id && condStrings.length ? condStrings.includes(g.id) : true)
      );
    }
    if (tableName === "memberships") {
      return (fixtures.memberships ?? []).filter((m) => {
        if (m.userId && !condStrings.includes(m.userId)) return false;
        if (m.groupId && !condStrings.includes(m.groupId)) return false;
        if (joinedTable && getTableName(joinedTable) === "groups") {
          return (fixtures.groups ?? []).some(
            (g) => g.id === m.groupId && !g.deletedAt
          );
        }
        return true;
      });
    }
    return [];
  };

  return {
    select: (_fields?: unknown) => ({
      from: (table: Table) => ({
        innerJoin: (joinedTable: Table, _on: unknown) => ({
          where: (condition: unknown) => ({
            limit: async (n: number) =>
              filterRows(table, joinedTable, condition).slice(0, n),
          }),
        }),
        where: (condition: unknown) => ({
          limit: async (n: number) =>
            filterRows(table, null, condition).slice(0, n),
        }),
      }),
    }),
  } as unknown as DatabaseInstance;
}

describe("lib/permissions.ts", () => {
  const mockAsset: Asset = {
    id: "asset-1",
    groupId: "group-1",
    uploaderId: "uploader-1",
    title: "Test PDF Note",
    fileType: "pdf",
    sizeBytes: 1024,
    r2Key: "random-r2-key-1",
    mimeType: "application/pdf",
    indexStatus: "indexed",
    indexError: null,
    indexedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  const mockGroup: Group = {
    id: "group-1",
    name: "CS 101 Study Group",
    description: "Intro to CS",
    code: "CS101",
    creatorId: "creator-user-id",
    coverStyle: "punch-card",
    youtubeUrl: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  it("denies access if the asset does not exist", async () => {
    const mockDb = createMockDb({ assets: [] });
    const hasAccess = await canAccessAsset(
      "any-user",
      "non-existent-asset",
      mockDb
    );
    expect(hasAccess).toBe(false);
  });

  it("grants access if user is an active member and the asset uploader", async () => {
    const uploaderMembership: Membership = {
      id: "mem-up",
      userId: "uploader-1",
      groupId: "group-1",
      role: "member",
      assetAccess: [],
      joinedAt: new Date(),
    };
    const mockDb = createMockDb({
      assets: [mockAsset],
      groups: [mockGroup],
      memberships: [uploaderMembership],
    });
    const hasAccess = await canAccessAsset("uploader-1", "asset-1", mockDb);
    expect(hasAccess).toBe(true);
  });

  it("denies uploader access if removed from group or group is soft-deleted", async () => {
    const removedDb = createMockDb({
      assets: [mockAsset],
      groups: [mockGroup],
      memberships: [],
    });
    expect(await canAccessAsset("uploader-1", "asset-1", removedDb)).toBe(false);

    const deletedGroupDb = createMockDb({
      assets: [mockAsset],
      groups: [{ ...mockGroup, deletedAt: new Date() }],
      memberships: [
        {
          id: "mem-up",
          userId: "uploader-1",
          groupId: "group-1",
          role: "member",
          assetAccess: [],
          joinedAt: new Date(),
        },
      ],
    });
    expect(await canAccessAsset("uploader-1", "asset-1", deletedGroupDb)).toBe(false);
  });

  it("grants access if user is the group creator", async () => {
    const mockDb = createMockDb({
      assets: [mockAsset],
      groups: [mockGroup],
    });
    const hasAccess = await canAccessAsset(
      "creator-user-id",
      "asset-1",
      mockDb
    );
    expect(hasAccess).toBe(true);
  });

  it("grants access if user has membership role 'creator'", async () => {
    const membership: Membership = {
      id: "mem-1",
      userId: "member-with-creator-role",
      groupId: "group-1",
      role: "creator",
      assetAccess: [],
      joinedAt: new Date(),
    };
    const mockDb = createMockDb({
      assets: [mockAsset],
      groups: [{ ...mockGroup, creatorId: "other-creator" }],
      memberships: [membership],
    });
    const hasAccess = await canAccessAsset(
      "member-with-creator-role",
      "asset-1",
      mockDb
    );
    expect(hasAccess).toBe(true);
  });

  it("denies access if member has not been delegated access to this asset", async () => {
    const membership: Membership = {
      id: "mem-2",
      userId: "student-1",
      groupId: "group-1",
      role: "member",
      assetAccess: ["other-asset-id"],
      joinedAt: new Date(),
    };
    const mockDb = createMockDb({
      assets: [mockAsset],
      groups: [mockGroup],
      memberships: [membership],
    });
    const hasAccess = await canAccessAsset("student-1", "asset-1", mockDb);
    expect(hasAccess).toBe(false);
  });

  it("grants access if member has assetId in assetAccess array", async () => {
    const membership: Membership = {
      id: "mem-3",
      userId: "student-2",
      groupId: "group-1",
      role: "member",
      assetAccess: ["asset-1", "asset-99"],
      joinedAt: new Date(),
    };
    const mockDb = createMockDb({
      assets: [mockAsset],
      groups: [mockGroup],
      memberships: [membership],
    });
    const hasAccess = await canAccessAsset("student-2", "asset-1", mockDb);
    expect(hasAccess).toBe(true);
  });

  it("denies access if user is not in the group at all", async () => {
    const mockDb = createMockDb({
      assets: [mockAsset],
      groups: [mockGroup],
      memberships: [],
    });
    const hasAccess = await canAccessAsset("outsider-user", "asset-1", mockDb);
    expect(hasAccess).toBe(false);
  });

  it("canManageAssetAccess returns true for group creator and false for non-creators", async () => {
    const mockDb = createMockDb({ groups: [mockGroup] });
    const isCreator = await canManageAssetAccess(
      "creator-user-id",
      "group-1",
      mockDb
    );
    expect(isCreator).toBe(true);

    const nonCreator = await canManageAssetAccess(
      "student-1",
      "group-1",
      mockDb
    );
    expect(nonCreator).toBe(false);
  });

  it("isGroupMember accurately reflects membership presence", async () => {
    const membership: Membership = {
      id: "mem-1",
      userId: "member-1",
      groupId: "group-1",
      role: "member",
      assetAccess: [],
      joinedAt: new Date(),
    };
    const mockDb = createMockDb({
      memberships: [membership],
      groups: [mockGroup],
    });
    expect(await isGroupMember("member-1", "group-1", mockDb)).toBe(true);
    expect(await isGroupMember("stranger", "group-1", mockDb)).toBe(false);
  });

  it("denies membership and asset access when group is soft-deleted", async () => {
    const membership: Membership = {
      id: "mem-1",
      userId: "member-1",
      groupId: "group-1",
      role: "member",
      assetAccess: ["asset-1"],
      joinedAt: new Date(),
    };
    const deletedGroup: Group = {
      ...mockGroup,
      deletedAt: new Date(),
    };
    const mockDb = createMockDb({
      assets: [mockAsset],
      memberships: [membership],
      groups: [deletedGroup],
    });
    expect(await getGroupMembership("member-1", "group-1", mockDb)).toBeNull();
    expect(await isGroupMember("member-1", "group-1", mockDb)).toBe(false);
    expect(await isGroupCreator("creator-user-id", "group-1", mockDb)).toBe(false);
    expect(await canAccessAsset("member-1", "asset-1", mockDb)).toBe(false);
  });

  it("isGroupCreator returns true for group creator and false for others", async () => {
    const mockDb = createMockDb({ groups: [mockGroup] });
    expect(await isGroupCreator("creator-user-id", "group-1", mockDb)).toBe(
      true
    );
    expect(await isGroupCreator("student-1", "group-1", mockDb)).toBe(false);
  });
});
