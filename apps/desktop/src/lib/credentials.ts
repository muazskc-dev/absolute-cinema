import { invoke } from "@tauri-apps/api/core";

import { isTauriRuntime } from "./mpv";

/**
 * OS credential store (Windows Credential Manager). Outside Tauri (plain browser
 * dev) it falls back to memory, so nothing secret ever reaches web storage.
 */
const memory = new Map<string, string>();

export const credentials = {
  async get(key: string): Promise<string | null> {
    if (!isTauriRuntime()) return memory.get(key) ?? null;
    return invoke<string | null>("credential_get", { key });
  },
  async set(key: string, value: string): Promise<void> {
    if (!isTauriRuntime()) return void memory.set(key, value);
    await invoke<void>("credential_set", { key, value });
  },
  async delete(key: string): Promise<void> {
    if (!isTauriRuntime()) return void memory.delete(key);
    await invoke<void>("credential_delete", { key });
  },
};
