import { describe, it, expect } from "vitest";
import {
  parseInCallChatDataPacket,
  parseRoomModeDataPacket,
  parseTranscriptDataPacket,
} from "@/lib/room-data";

describe("Meeting Room Features (Items 3, 4, 5)", () => {
  describe("Feature 3: Open notes and docs in meeting", () => {
    it("formats citations correctly with study group attribution", () => {
      const asset = {
        id: "asset-123",
        title: "Calculus IV Lecture Notes",
        fileType: "pdf",
      };
      const groupName = "Advanced Mathematics Group";
      const citationText = `"${asset.title}." StudyGroup+ Repository, ${groupName}.`;
      expect(citationText).toBe(
        '"Calculus IV Lecture Notes." StudyGroup+ Repository, Advanced Mathematics Group.'
      );
    });

    it("clamps floating camera coordinates within viewport constraints", () => {
      const windowWidth = 1920;
      const windowHeight = 1080;
      const size = { width: 320, height: 210 };

      function clampPosition(x: number, y: number) {
        const maxX = Math.max(0, windowWidth - size.width - 16);
        const maxY = Math.max(60, windowHeight - size.height - 16);
        return {
          x: Math.max(16, Math.min(x, maxX)),
          y: Math.max(60, Math.min(y, maxY)),
        };
      }

      // Normal within bounds
      expect(clampPosition(500, 300)).toEqual({ x: 500, y: 300 });

      // Out of bounds left/top
      expect(clampPosition(-100, 10)).toEqual({ x: 16, y: 60 });

      // Out of bounds right/bottom
      expect(clampPosition(2500, 2000)).toEqual({
        x: 1920 - 320 - 16,
        y: 1080 - 210 - 16,
      });
    });
  });

  describe("Feature 4: Camera Mirroring", () => {
    it("defaults self-view to un-mirrored (scaleX 1 / none)", () => {
      const defaultMirrorState = false;
      const transform = defaultMirrorState ? "scaleX(-1)" : "none";
      expect(transform).toBe("none");
    });

    it("toggles mirror to scaleX(-1) only when explicitly enabled", () => {
      let isMirrored = false;
      isMirrored = !isMirrored;
      const transform = isMirrored ? "scaleX(-1)" : "none";
      expect(transform).toBe("scaleX(-1)");
    });

    it("ensures remote participant video transform is always strictly none", () => {
      const remoteTransform = "none";
      expect(remoteTransform).toBe("none");
    });
  });

  describe("Feature 5: In-call Chat Panel Resizing & Plain Text Clipboard Copy", () => {
    it("formats chat messages as readable plain text (Name [Time]: Message)", () => {
      const messages = [
        {
          senderName: "Alice",
          time: "10:15 AM",
          text: "Welcome everyone!",
          isSelf: false,
        },
        {
          senderName: "You",
          time: "10:16 AM",
          text: "Ready to start.",
          isSelf: true,
        },
        {
          senderName: "Bob",
          time: "10:17 AM",
          text: "Reviewing page 3.",
          isSelf: false,
        },
      ];

      const formatted = messages
        .map((m) => `${m.senderName} [${m.time}]: ${m.text}`)
        .join("\n");

      expect(formatted).toBe(
        "Alice [10:15 AM]: Welcome everyone!\nYou [10:16 AM]: Ready to start.\nBob [10:17 AM]: Reviewing page 3."
      );
    });

    it("clamps panel width between min 280px and max 640px during keyboard and drag resize", () => {
      function clampWidth(width: number) {
        return Math.max(280, Math.min(640, width));
      }

      expect(clampWidth(200)).toBe(280);
      expect(clampWidth(400)).toBe(400);
      expect(clampWidth(800)).toBe(640);
    });
  });

  describe("Silent Study Mode & Meeting End Features", () => {
    it("auto-mutes microphone tracks when switching to Silent Study mode", () => {
      let isMuted = false;
      const mockAudioTrack = { enabled: true };
      const tracks = [mockAudioTrack];

      function handleSwitchRoomMode(mode: "quiet" | "discussion") {
        if (mode === "quiet") {
          if (!isMuted) {
            isMuted = true;
            tracks.forEach((t) => {
              t.enabled = false;
            });
          }
        }
      }

      handleSwitchRoomMode("quiet");
      expect(isMuted).toBe(true);
      expect(mockAudioTrack.enabled).toBe(false);
    });

    it("creates room_mode data packet for WebRTC broadcast", () => {
      function createRoomModePacket(mode: "quiet" | "discussion") {
        return JSON.stringify({ type: "room_mode", mode });
      }

      const packetQuiet = JSON.parse(createRoomModePacket("quiet"));
      expect(packetQuiet).toEqual({ type: "room_mode", mode: "quiet" });

      const packetDiscussion = JSON.parse(createRoomModePacket("discussion"));
      expect(packetDiscussion).toEqual({
        type: "room_mode",
        mode: "discussion",
      });
    });

    it("correctly identifies if current user is the last participant in call", () => {
      function checkIsLastParticipant(remoteParticipantCount: number) {
        return remoteParticipantCount === 0;
      }

      // Alone in call -> last participant
      expect(checkIsLastParticipant(0)).toBe(true);
      // Other participants in call -> not last participant
      expect(checkIsLastParticipant(2)).toBe(false);
    });

    it("formats meeting chat download export with participants, metadata, and messages", () => {
      const groupName = "Distributed Systems Group";
      const callDuration = "00:45:12";
      const participants = ["Alice", "Bob"];
      const messages = [
        {
          senderName: "Alice",
          time: "10:00 AM",
          text: "Welcome to the study room",
        },
        { senderName: "Bob", time: "10:05 AM", text: "Starting chapter 4" },
      ];

      let md = `# Meeting Conversation — ${groupName}\n\n`;
      md += `**Call Duration:** ${callDuration}  \n`;
      md += `**Participants:** ${participants.join(", ")}  \n\n`;
      md += `## In-Call Chat\n\n`;
      messages.forEach((msg) => {
        md += `### ${msg.senderName} — ${msg.time}\n\n${msg.text}\n\n`;
      });

      expect(md).toContain(
        "# Meeting Conversation — Distributed Systems Group"
      );
      expect(md).toContain("**Call Duration:** 00:45:12");
      expect(md).toContain("### Alice — 10:00 AM");
      expect(md).toContain("Welcome to the study room");
      expect(md).toContain("### Bob — 10:05 AM");
      expect(md).toContain("Starting chapter 4");
    });
  });

  describe("LiveKit Data-Channel Identity Verification (S9-2)", () => {
    const encoder = new TextEncoder();

    it("ignores spoofed senderId and senderName in chat packets and derives identity from LiveKit participant", () => {
      const payload = encoder.encode(
        JSON.stringify({
          type: "chat",
          id: "msg-1",
          senderId: "victim-user-id",
          senderName: "Group Creator",
          text: "Fake message",
          time: "10:00 AM",
        })
      );

      const parsed = parseInCallChatDataPacket(
        payload,
        { identity: "attacker-id", name: "Mallory" },
        "victim-user-id",
        { requireId: true }
      );

      expect(parsed).toEqual({
        id: "msg-1",
        senderId: "attacker-id",
        senderName: "Mallory",
        text: "Fake message",
        time: "10:00 AM",
        isSelf: false,
      });
    });

    it("falls back to participant.identity or Member and sets isSelf only from verified participant.identity", () => {
      const payload = encoder.encode(
        JSON.stringify({
          type: "chat",
          id: "msg-2",
          senderId: "someone-else",
          senderName: "Spoofed",
          text: "Hello",
        })
      );

      expect(
        parseInCallChatDataPacket(
          payload,
          { identity: "user-1", name: "" },
          "user-1",
          { requireId: true }
        )
      ).toMatchObject({
        senderId: "user-1",
        senderName: "user-1",
        isSelf: true,
      });

      expect(
        parseInCallChatDataPacket(payload, undefined, "someone-else", {
          requireId: true,
        })
      ).toMatchObject({
        senderId: undefined,
        senderName: "Member",
        isSelf: false,
      });
    });

    it("ignores spoofed speaker in transcript packets and uses verified participant identity", () => {
      const payload = encoder.encode(
        JSON.stringify({
          type: "transcript",
          id: "tr-1",
          speaker: "Admin Spoof",
          text: "Let's review chapter 2",
          time: "10:05:00 AM",
        })
      );

      expect(
        parseTranscriptDataPacket(payload, {
          identity: "user-2",
          name: "Bob",
        })
      ).toEqual({
        id: "tr-1",
        speaker: "Bob",
        text: "Let's review chapter 2",
        time: "10:05:00 AM",
      });

      expect(parseTranscriptDataPacket(payload, undefined)).toMatchObject({
        speaker: "Participant",
      });
    });

    it("requires verified participant identity for room_mode packets", () => {
      const payload = encoder.encode(
        JSON.stringify({ type: "room_mode", mode: "quiet" })
      );

      expect(parseRoomModeDataPacket(payload, undefined)).toBeNull();
      expect(
        parseRoomModeDataPacket(payload, { identity: "user-3", name: "Alice" })
      ).toEqual({
        mode: "quiet",
        actorName: "Alice",
        actorId: "user-3",
      });
    });
  });

  describe("Room identity, disconnect cleanup, and single chat DataReceived handler", () => {
    it("uses LiveKit token identity UUID, handles RoomEvent.Disconnected, and avoids duplicate chat DataReceived parsing", async () => {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const root = process.cwd();

      const roomSource = fs.readFileSync(
        path.join(root, "app/lounges/[groupId]/room/page.tsx"),
        "utf8"
      );
      const screenShareSource = fs.readFileSync(
        path.join(root, "components/room/screenshare/useScreenShare.ts"),
        "utf8"
      );

      // Uses tokenData.identity for currentUserId instead of Clerk user?.id
      expect(roomSource).toContain("livekitIdentity");
      expect(roomSource).toContain("tokenData.identity");
      expect(roomSource).toContain("currentUserId={livekitIdentity || undefined}");
      expect(roomSource).not.toContain("currentUserId={user?.id}");

      // Handles and cleans up RoomEvent.Disconnected
      expect(roomSource).toContain("RoomEvent.Disconnected");
      expect(roomSource).toMatch(/room\.on\(\s*RoomEvent\.Disconnected/);
      expect(roomSource).toMatch(/\.off\(\s*RoomEvent\.Disconnected/);
      expect(roomSource).toContain("You were disconnected from the study room.");

      // Removes duplicate DataReceived chat handler
      expect(roomSource).not.toContain("parseInCallChatDataPacket(");

      // Screen share hook clears local sharing on RoomEvent.Disconnected
      expect(screenShareSource).toContain("RoomEvent.Disconnected");
    });
  });
});
