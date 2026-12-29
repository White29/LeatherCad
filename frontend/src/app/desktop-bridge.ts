export interface RecentProject {
  id: string;
  name: string;
  path: string;
  size?: number;
  modifiedAt?: number;
  available?: boolean;
}
export interface DesktopBridge {
  onCloseRequest(callback: () => void): () => void;
  approveClose(): void;
  open(): Promise<{token: string; name: string; text: string} | null>;
  acceptOpen(token: string): Promise<void>;
  reset(): Promise<void>;
  save(text: string, saveAs: boolean): Promise<{name: string} | null>;
  recent(): Promise<RecentProject[]>;
  createProject(name: string, text: string): Promise<{name: string} | null>;
  revealRecent(id: string): Promise<boolean>;
  openRecent(id: string): Promise<{token: string; name: string; text: string}>;
}
declare global {
  interface Window {
    leatherCadDesktop?: DesktopBridge;
  }
}
