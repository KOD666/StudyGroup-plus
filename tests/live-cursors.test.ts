import { describe, it, expect } from "vitest";
import {
  clientToFraction,
  fractionToPixels,
} from "@/components/room/viewer/cursors/cursorCoordinates";
import {
  getParticipantCursorColor,
  CURSOR_PALETTE,
} from "@/components/room/viewer/cursors/cursorPalette";

describe("Live Cursor Coordinates and Palette", () => {
  it("normalizes client coordinates to fractions clamped between 0 and 1", () => {
    const mockRect = {
      left: 100,
      top: 50,
      width: 500,
      height: 400,
      right: 600,
      bottom: 450,
      x: 100,
      y: 50,
      toJSON: () => {},
    } as DOMRect;

    // Inside rect (center)
    const center = clientToFraction(350, 250, mockRect);
    expect(center.x).toBe(0.5);
    expect(center.y).toBe(0.5);

    // Top-left boundary
    const topLeft = clientToFraction(100, 50, mockRect);
    expect(topLeft.x).toBe(0);
    expect(topLeft.y).toBe(0);

    // Outside bounds (clamped to [0, 1])
    const outLeft = clientToFraction(50, -10, mockRect);
    expect(outLeft.x).toBe(0);
    expect(outLeft.y).toBe(0);

    const outRight = clientToFraction(900, 800, mockRect);
    expect(outRight.x).toBe(1);
    expect(outRight.y).toBe(1);
  });

  it("converts normalized fractions back into pixel offsets", () => {
    const mockRect = {
      left: 0,
      top: 0,
      width: 1000,
      height: 800,
      right: 1000,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON: () => {},
    } as DOMRect;

    const px = fractionToPixels(0.25, 0.75, mockRect);
    expect(px.px).toBe(250);
    expect(px.py).toBe(600);
  });

  it("deterministically returns a fixed palette color for a participant identity", () => {
    const color1 = getParticipantCursorColor("user-alice");
    const color2 = getParticipantCursorColor("user-alice");
    const colorBob = getParticipantCursorColor("user-bob");

    expect(color1).toBe(color2);
    expect(CURSOR_PALETTE).toContain(color1);
    expect(CURSOR_PALETTE).toContain(colorBob);
  });
});
