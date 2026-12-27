export interface RecentProject {
  id: string;
  name: string;
  path: string;
}
export interface DesktopBridge {
  onCloseRequest(callback: () => void): () => void;
  approveClose(): void;
  open(): Promise<{token: string; name: string; text: string} | null>;
  acceptOpen(token: string): Promise<void>;
  reset(): Promise<void>;
  save(text: string, saveAs: boolean): Promise<{name: string} | null>;
  recent(): Promise<RecentProject[]>;
  openRecent(id: string): Promise<{token: string; name: string; text: string}>;
}
declare global {
  interface Window {
    leatherCadDesktop?: DesktopBridge;
  }
}
