import * as SecureStore from "expo-secure-store";
import type { TokenStore, Tokens } from "@smart-parking/shared";

const KEY = "tokens";

/** Tokens live in the phone's protected storage (Android Keystore), never in plain files. */
export const tokenStore: TokenStore = {
  async get(): Promise<Tokens | null> {
    try {
      const raw = await SecureStore.getItemAsync(KEY);
      return raw ? (JSON.parse(raw) as Tokens) : null;
    } catch {
      return null;
    }
  },
  async set(tokens: Tokens | null): Promise<void> {
    if (tokens) await SecureStore.setItemAsync(KEY, JSON.stringify(tokens));
    else await SecureStore.deleteItemAsync(KEY);
  },
};
