/** The few fields of a `KeyboardEvent` the shortcut check needs (so it can be tested without a browser). */
export interface KeyLike {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly isComposing?: boolean;
}

/**
 * Is this key press the "Go to" shortcut? Exactly two chords, both with a modifier:
 *
 *  - Ctrl+K (Cmd+K on a Mac), the common palette shortcut;
 *  - Alt+G, Tally's own "Go To".
 *
 * Because every accepted chord carries a modifier, it can safely fire while the user is typing in a text field
 * (a plain letter never does), and AltGr (reported as Ctrl+Alt on Windows, used to type characters) is not a
 * match for either. Presses that are part of an IME composition are ignored.
 */
export function isPaletteShortcut(event: KeyLike): boolean {
  if (event.isComposing) return false;
  if (event.shiftKey) return false;
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey) return key === "k";
  // On a Mac, Option+G produces a different character, so also accept the physical key.
  if (event.altKey && !event.ctrlKey && !event.metaKey) return key === "g" || event.code === "KeyG";
  return false;
}
