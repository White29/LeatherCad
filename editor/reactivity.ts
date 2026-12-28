/** The editor accepts reactive state from its host, without importing a UI framework. */
export interface ReadState<T> { (): T; }
export interface WriteState<T> extends ReadState<T> {
  set(value: T): void;
  asReadonly(): ReadState<T>;
}
export interface EditorReactivity {
  signal<T>(value: T): WriteState<T>;
  computed<T>(read: () => T): ReadState<T>;
}
