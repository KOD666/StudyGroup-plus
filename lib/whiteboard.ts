export type WhiteboardTheme = "light" | "dark";

export interface WhiteboardSceneData {
  elements: readonly Record<string, unknown>[];
  appState?: {
    viewBackgroundColor?: string;
    gridSize?: number | null;
    theme?: WhiteboardTheme;
  };
  files?: Record<string, unknown>;
}

const WHITEBOARD_STORAGE_PREFIX = "studygroup_whiteboard_";

export function getWhiteboardStorageKey(groupId: string): string {
  return `${WHITEBOARD_STORAGE_PREFIX}${groupId}`;
}

export function mapResolvedThemeToExcalidraw(
  resolvedTheme: "light" | "dark"
): WhiteboardTheme {
  return resolvedTheme === "dark" ? "dark" : "light";
}

function sanitizeAppStateForStorage(
  appState?: Record<string, unknown>
): WhiteboardSceneData["appState"] {
  if (!appState) return undefined;
  const cleaned: WhiteboardSceneData["appState"] = {};
  if (typeof appState.viewBackgroundColor === "string") {
    cleaned.viewBackgroundColor = appState.viewBackgroundColor;
  }
  if (typeof appState.gridSize === "number" || appState.gridSize === null) {
    cleaned.gridSize = appState.gridSize;
  }
  return cleaned;
}

export function serializeWhiteboardScene(scene: {
  elements: readonly unknown[];
  appState?: Record<string, unknown>;
  files?: Record<string, unknown>;
}): string {
  return JSON.stringify(
    {
      type: "excalidraw",
      version: 2,
      source: "https://studygroup.plus",
      elements: scene.elements,
      appState: sanitizeAppStateForStorage(scene.appState) ?? {},
      files: scene.files ?? {},
    },
    null,
    2
  );
}

export function parseWhiteboardScene(rawJson: string): WhiteboardSceneData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("The selected file is not valid .excalidraw JSON.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid .excalidraw scene payload.");
  }

  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.elements)) {
    throw new Error("Whiteboard scene must contain an elements array.");
  }

  return {
    elements: record.elements as Record<string, unknown>[],
    appState:
      record.appState && typeof record.appState === "object"
        ? sanitizeAppStateForStorage(record.appState as Record<string, unknown>)
        : undefined,
    files:
      record.files && typeof record.files === "object"
        ? (record.files as Record<string, unknown>)
        : undefined,
  };
}

function getDefaultStorage(): Storage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function loadWhiteboardDraft(
  groupId: string,
  storage: Storage | undefined = getDefaultStorage()
): WhiteboardSceneData | null {
  if (!storage || !groupId) return null;
  try {
    const raw = storage.getItem(getWhiteboardStorageKey(groupId));
    if (!raw) return null;
    return parseWhiteboardScene(raw);
  } catch {
    return null;
  }
}

export function saveWhiteboardDraft(
  groupId: string,
  scene: {
    elements: readonly unknown[];
    appState?: Record<string, unknown>;
    files?: Record<string, unknown>;
  },
  storage: Storage | undefined = getDefaultStorage()
): boolean {
  if (!storage || !groupId) return false;
  try {
    storage.setItem(
      getWhiteboardStorageKey(groupId),
      serializeWhiteboardScene(scene)
    );
    return true;
  } catch {
    return false;
  }
}

export function clearWhiteboardDraft(
  groupId: string,
  storage: Storage | undefined = getDefaultStorage()
): void {
  if (!storage || !groupId) return;
  try {
    storage.removeItem(getWhiteboardStorageKey(groupId));
  } catch {
    // Ignore storage restriction errors
  }
}
