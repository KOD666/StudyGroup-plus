import { describe, it, expect } from "vitest";
import { isValidYouTubeUrl } from "@/lib/utils";

describe("YouTube URL Validation (isValidYouTubeUrl)", () => {
  it("accepts standard watch URLs", () => {
    expect(
      isValidYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    ).toBe(true);
    expect(
      isValidYouTubeUrl("http://www.youtube.com/watch?v=dQw4w9WgXcQ")
    ).toBe(true);
    expect(
      isValidYouTubeUrl("https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s")
    ).toBe(true);
  });

  it("accepts mobile YouTube URLs", () => {
    expect(isValidYouTubeUrl("https://m.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
      true
    );
  });

  it("accepts short youtu.be URLs", () => {
    expect(isValidYouTubeUrl("https://youtu.be/dQw4w9WgXcQ")).toBe(true);
    expect(isValidYouTubeUrl("https://youtu.be/dQw4w9WgXcQ?t=10")).toBe(true);
  });

  it("accepts live stream and embed URLs", () => {
    expect(isValidYouTubeUrl("https://www.youtube.com/live/jfKfPfyJRdk")).toBe(
      true
    );
    expect(isValidYouTubeUrl("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe(
      true
    );
    expect(
      isValidYouTubeUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ")
    ).toBe(true);
  });

  it("accepts channel and playlist URLs", () => {
    expect(isValidYouTubeUrl("https://www.youtube.com/@veritasium")).toBe(true);
    expect(
      isValidYouTubeUrl("https://www.youtube.com/playlist?list=PL1234567890")
    ).toBe(true);
  });

  it("rejects non-YouTube domains", () => {
    expect(isValidYouTubeUrl("https://vimeo.com/12345678")).toBe(false);
    expect(isValidYouTubeUrl("https://google.com")).toBe(false);
    expect(isValidYouTubeUrl("https://twitch.tv/streamer")).toBe(false);
  });

  it("rejects subdomain spoofing and phishing attempts", () => {
    expect(
      isValidYouTubeUrl("https://youtube.com.attacker.com/watch?v=123")
    ).toBe(false);
    expect(isValidYouTubeUrl("https://notyoutube.com")).toBe(false);
    expect(isValidYouTubeUrl("https://fake-youtube.com/watch?v=123")).toBe(
      false
    );
  });

  it("rejects non-http/https protocols and malformed strings", () => {
    expect(isValidYouTubeUrl("javascript:alert(1)")).toBe(false);
    expect(isValidYouTubeUrl("ftp://youtube.com/watch")).toBe(false);
    expect(isValidYouTubeUrl("not-a-valid-url")).toBe(false);
    expect(isValidYouTubeUrl("")).toBe(false);
    expect(isValidYouTubeUrl("   ")).toBe(false);
    expect(isValidYouTubeUrl(null as any)).toBe(false);
    expect(isValidYouTubeUrl(undefined as any)).toBe(false);
  });

  it("rejects empty youtu.be domain with no path", () => {
    expect(isValidYouTubeUrl("https://youtu.be/")).toBe(false);
    expect(isValidYouTubeUrl("https://youtu.be")).toBe(false);
  });
});
