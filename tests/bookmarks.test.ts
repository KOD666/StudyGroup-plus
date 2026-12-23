import { describe, expect, it } from "vitest";
import { parseBookmarks, toggleBookmark } from "@/lib/bookmarks";

describe("bookmarks", () => {
  it("survives bad stored data", () => {
    expect(parseBookmarks(null)).toEqual([]);
    expect(parseBookmarks("{oops")).toEqual([]);
    expect(parseBookmarks('{"a":1}')).toEqual([]);
    expect(parseBookmarks('["a",2]')).toEqual(["a"]);
  });

  it("toggles an id on and off", () => {
    expect(toggleBookmark([], "a")).toEqual(["a"]);
    expect(toggleBookmark(["a", "b"], "a")).toEqual(["b"]);
  });
});
