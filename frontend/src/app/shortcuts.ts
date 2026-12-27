type ShortcutEvent=Pick<KeyboardEvent,'ctrlKey'|'altKey'|'shiftKey'|'metaKey'|'isComposing'|'code'|'key'>;

/** Recognize the physical Z key even with Russian keyboard layout. */
export function isUndoShortcut(event: ShortcutEvent): boolean {
  if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.isComposing) return false;
  const key=event.key.toLowerCase();
  return event.code==='KeyZ' || key==='z' || key==='я';
}
