import { describe, expect, it } from "vitest";
import { isPaletteShortcut, type KeyLike } from "./shortcuts";

const press = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("isPaletteShortcut", () => {
  it("accepts Ctrl+K and Cmd+K in either case", () => {
    expect(isPaletteShortcut(press("k", { ctrlKey: true }))).toBe(true);
    expect(isPaletteShortcut(press("K", { ctrlKey: true }))).toBe(true);
    expect(isPaletteShortcut(press("k", { metaKey: true }))).toBe(true);
  });

  it("accepts Alt+G (Tally's Go To), including the Mac Option+G character", () => {
    expect(isPaletteShortcut(press("g", { altKey: true }))).toBe(true);
    expect(isPaletteShortcut(press("G", { altKey: true }))).toBe(true);
    expect(isPaletteShortcut(press("©", { altKey: true, code: "KeyG" }))).toBe(true);
  });

  it("never fires for plain keys, so typing in a field is not hijacked", () => {
    for (const key of ["k", "K", "g", "G", "/", "Enter", "Escape"]) {
      expect(isPaletteShortcut(press(key))).toBe(false);
    }
  });

  it("ignores other chords", () => {
    expect(isPaletteShortcut(press("g", { ctrlKey: true }))).toBe(false);
    expect(isPaletteShortcut(press("k", { altKey: true }))).toBe(false);
    expect(isPaletteShortcut(press("k", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isPaletteShortcut(press("g", { altKey: true, shiftKey: true }))).toBe(false);
    expect(isPaletteShortcut(press("a", { ctrlKey: true }))).toBe(false);
  });

  it("ignores AltGr (Ctrl+Alt), which types characters on many keyboards", () => {
    expect(isPaletteShortcut(press("k", { ctrlKey: true, altKey: true }))).toBe(false);
    expect(isPaletteShortcut(press("g", { ctrlKey: true, altKey: true }))).toBe(false);
  });

  it("ignores key presses that belong to an IME composition", () => {
    expect(isPaletteShortcut(press("k", { ctrlKey: true, isComposing: true }))).toBe(false);
  });
});
