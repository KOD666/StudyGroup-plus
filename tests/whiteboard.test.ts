import { describe, it, expect } from "vitest";
import {
  getWhiteboardStorageKey,
  mapResolvedThemeToExcalidraw,
  serializeWhiteboardScene,
  parseWhiteboardScene,
  loadWhiteboardDraft,
  saveWhiteboardDraft,
  clearWhiteboardDraft,
} from "@/lib/whiteboard";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("Whiteboard helpers", () => {
  it("maps StudyGroup+ resolved theme to Excalidraw theme", () => {
    expect(mapResolvedThemeToExcalidraw("light")).toBe("light");
    expect(mapResolvedThemeToExcalidraw("dark")).toBe("dark");
  });

  it("namespaces autosave keys by lounge groupId", () => {
    expect(getWhiteboardStorageKey("grp_123")).toBe(
      "studygroup_whiteboard_grp_123"
    );
  });

  it("serializes and parses .excalidraw scene payloads", () => {
    const json = serializeWhiteboardScene({
      elements: [{ id: "rect-1", type: "rectangle" }],
      appState: { viewBackgroundColor: "#ffffff", collaborators: new Map() },
      files: {},
    });

    const parsed = JSON.parse(json);
    expect(parsed.type).toBe("excalidraw");
    expect(parsed.version).toBe(2);
    expect(parsed.elements).toHaveLength(1);
    expect(parsed.appState.collaborators).toBeUndefined();

    const restored = parseWhiteboardScene(json);
    expect(restored.elements).toHaveLength(1);
    expect(restored.appState?.viewBackgroundColor).toBe("#ffffff");
  });

  it("rejects invalid or corrupt .excalidraw JSON payloads", () => {
    expect(() => parseWhiteboardScene("not json")).toThrow(/valid/i);
    expect(() => parseWhiteboardScene(JSON.stringify({ foo: "bar" }))).toThrow(
      /elements/i
    );
  });

  it("autosaves, loads, and clears per-lounge drafts", () => {
    const storage = createMemoryStorage();
    const saved = saveWhiteboardDraft(
      "lounge-1",
      { elements: [{ id: "el-1", type: "text" }] },
      storage
    );
    expect(saved).toBe(true);

    const loaded = loadWhiteboardDraft("lounge-1", storage);
    expect(loaded?.elements).toHaveLength(1);
    expect(loadWhiteboardDraft("lounge-2", storage)).toBeNull();

    clearWhiteboardDraft("lounge-1", storage);
    expect(loadWhiteboardDraft("lounge-1", storage)).toBeNull();
  });
});
