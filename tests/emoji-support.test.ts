import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Mock Clerk auth
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { POST as sendMessage } from "@/app/api/groups/[groupId]/messages/route";

// Mock DB
vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
  },
}));

import { db } from "@/lib/db";

/**
 * Helper to simulate cursor-based emoji insertion
 */
export function insertEmojiAtCursor(
  text: string,
  emoji: string,
  selectionStart: number | null,
  selectionEnd: number | null
): { newText: string; newCursorPos: number } {
  const start =
    selectionStart !== null && selectionStart !== undefined
      ? Math.min(selectionStart, text.length)
      : text.length;
  const end =
    selectionEnd !== null && selectionEnd !== undefined
      ? Math.min(selectionEnd, text.length)
      : start;

  const newText = text.slice(0, start) + emoji + text.slice(end);
  const newCursorPos = start + emoji.length;
  return { newText, newCursorPos };
}

describe("Emoji Support & Multi-Codepoint Round-Trip Verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockUser = {
    id: "user-test-1",
    clerkId: "clerk_test",
    name: "Arya Researcher",
    email: "arya@example.com",
    avatarUrl: null,
  };

  // Multi-codepoint test fixtures
  const skinToneEmoji = "👋🏽"; // U+1F44B + U+1F3FD (4 UTF-16 code units, 2 unicode code points, 8 UTF-8 bytes)
  const flagEmoji = "🇺🇸"; // U+1F1FA + U+1F1F8 (4 UTF-16 code units, 2 code points, 8 UTF-8 bytes)
  const zwjEmoji = "🧑🏽‍💻"; // technologist with skin tone (multi-codepoint with ZWJ)
  const familyEmoji = "👨‍👩‍👧‍👦"; // family (multi-person ZWJ sequence)

  describe("Multi-codepoint verification", () => {
    it("recognizes multi-codepoints correctly without splitting", () => {
      // 👋🏽 consists of 2 unicode code points
      const skinTonePoints = Array.from(skinToneEmoji);
      expect(skinTonePoints).toHaveLength(2);

      // 🇺🇸 consists of 2 regional indicator symbols
      const flagPoints = Array.from(flagEmoji);
      expect(flagPoints).toHaveLength(2);

      // Combined test string
      const testString = `Hello ${skinToneEmoji} welcome ${flagEmoji} dev ${zwjEmoji}!`;
      expect(testString).toContain(skinToneEmoji);
      expect(testString).toContain(flagEmoji);
      expect(testString).toContain(zwjEmoji);
    });
  });

  describe("Group Messages API & Database Layer (Lounge Chat)", () => {
    it("stores and returns multi-codepoint emoji without truncation or mangling", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_test" } as any);

      // 1. User lookup
      // 2. isGroupMember lookup
      // 3. Group existence lookup
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-1", userId: mockUser.id, groupId: "grp-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "grp-1" }],
            }),
          }),
        } as any;
      });

      const complexEmojiMessage = `Study session starting! ${skinToneEmoji} Flags: ${flagEmoji} Coding: ${zwjEmoji} Family: ${familyEmoji}`;

      let insertedValues: any = null;
      vi.mocked(db.insert).mockReturnValue({
        values: (val: any) => {
          insertedValues = val;
          return {
            returning: async () => [
              {
                id: "msg-123",
                groupId: "grp-1",
                senderId: mockUser.id,
                text: val.text,
                createdAt: new Date(),
              },
            ],
          };
        },
      } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/grp-1/messages",
        {
          method: "POST",
          body: JSON.stringify({ text: complexEmojiMessage }),
        }
      );

      const res = await sendMessage(req, {
        params: Promise.resolve({ groupId: "grp-1" }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();

      // Verify DB received exact unicode string without mangling
      expect(insertedValues.text).toBe(complexEmojiMessage);
      // Verify API response returned exact string
      expect(json.message.text).toBe(complexEmojiMessage);
      expect(json.message.text).toContain(skinToneEmoji);
      expect(json.message.text).toContain(flagEmoji);
      expect(json.message.text).toContain(zwjEmoji);
      expect(json.message.text).toContain(familyEmoji);
    });
  });

  describe("LiveKit WebRTC Data Channel Round-Trip (In-Call Chat)", () => {
    it("encodes and decodes multi-codepoint emojis identically over UTF-8 TextEncoder / TextDecoder", () => {
      const payload = {
        type: "chat",
        id: "incall-test-1",
        text: `Live meeting chat: ${skinToneEmoji} thumbs up 👍🏿 flag ${flagEmoji} nerd ${zwjEmoji}`,
        senderName: "Arya",
        senderId: "user-1",
        time: "14:30",
      };

      // Exactly mirrors meeting room sender:
      const encoder = new TextEncoder();
      const rawBytes = encoder.encode(JSON.stringify(payload));
      expect(rawBytes).toBeInstanceOf(Uint8Array);

      // Exactly mirrors meeting room receiver:
      const decoder = new TextDecoder("utf-8");
      const decodedJsonString = decoder.decode(rawBytes);
      const receivedPayload = JSON.parse(decodedJsonString);

      expect(receivedPayload.text).toBe(payload.text);
      expect(receivedPayload.text).toContain(skinToneEmoji);
      expect(receivedPayload.text).toContain("👍🏿");
      expect(receivedPayload.text).toContain(flagEmoji);
      expect(receivedPayload.text).toContain(zwjEmoji);

      // Verify no code point splitting
      const originalCodePoints = Array.from(payload.text);
      const decodedCodePoints = Array.from(receivedPayload.text);
      expect(decodedCodePoints).toEqual(originalCodePoints);
    });
  });

  describe("Cursor-Based Emoji Insertion Logic", () => {
    it("inserts emoji at cursor position in middle of input", () => {
      const initial = "Hello world";
      // Cursor between "Hello " and "world" (index 6)
      const { newText, newCursorPos } = insertEmojiAtCursor(
        initial,
        skinToneEmoji,
        6,
        6
      );
      expect(newText).toBe(`Hello ${skinToneEmoji}world`);
      expect(newCursorPos).toBe(6 + skinToneEmoji.length);
    });

    it("inserts emoji at the beginning when cursor is at 0", () => {
      const initial = "Good morning";
      const { newText, newCursorPos } = insertEmojiAtCursor(
        initial,
        flagEmoji,
        0,
        0
      );
      expect(newText).toBe(`${flagEmoji}Good morning`);
      expect(newCursorPos).toBe(flagEmoji.length);
    });

    it("appends emoji at the end when cursor is null or at the end", () => {
      const initial = "Nice note";
      const { newText, newCursorPos } = insertEmojiAtCursor(
        initial,
        zwjEmoji,
        null,
        null
      );
      expect(newText).toBe(`Nice note${zwjEmoji}`);
      expect(newCursorPos).toBe(initial.length + zwjEmoji.length);
    });

    it("replaces selected text when selectionStart !== selectionEnd", () => {
      const initial = "Replace TARGET word";
      // Select "TARGET" (start: 8, end: 14)
      const { newText, newCursorPos } = insertEmojiAtCursor(
        initial,
        skinToneEmoji,
        8,
        14
      );
      expect(newText).toBe(`Replace ${skinToneEmoji} word`);
      expect(newCursorPos).toBe(8 + skinToneEmoji.length);
    });
  });
});
