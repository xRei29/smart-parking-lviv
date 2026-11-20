import "../src/polyfills";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import * as Notifications from "expo-notifications";
import {
  DarkTheme,
  DefaultTheme,
  type ErrorBoundaryProps,
  Stack,
  ThemeProvider,
  useRouter,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import "../src/i18n";
import "../src/network";
import { OfflineBanner } from "../src/OfflineBanner";
import { loadPrefs } from "../src/prefs";
import { useColors } from "../src/theme";
import { Button } from "../src/ui";

const DAY_MS = 24 * 60 * 60 * 1000;

// The splash screen (the "P" on the theme color) stays until the saved theme, language and data
// are back: no white flash and no jump from the light to the dark theme.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

// The last data the app has seen is kept on the phone, so the session, history, garage, payments
// and fines are shown without internet. A price (quote) is never reused: it must be fresh.
const persister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: "smart-parking-cache",
});

/** A tap on a reminder opens the screen it points to (the session). */
function useReminderTaps() {
  const router = useRouter();
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const url = response?.notification.request.content.data?.["url"];
    if (typeof url === "string") router.push(url as never);
  }, [response, router]);
}

/**
 * Any error inside a screen shows this instead of closing the app (a release build has no red
 * error screen: without it the app simply disappears).
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const { t } = useTranslation();
  const c = useColors();
  return (
    <View
      style={{ flex: 1, backgroundColor: c.bg, padding: 24, justifyContent: "center", gap: 16 }}
    >
      <Text style={{ color: c.text, fontSize: 24, fontWeight: "800" }}>{t("errors.generic")}</Text>
      <Text style={{ color: c.textMuted, fontSize: 13 }}>{error.message}</Text>
      <Button title={t("account.retry")} onPress={() => void retry()} />
    </View>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, gcTime: DAY_MS } } }),
  );
  const c = useColors();
  const [prefsReady, setPrefsReady] = useState(false);
  const [cacheReady, setCacheReady] = useState(false);
  useEffect(() => {
    void loadPrefs().finally(() => setPrefsReady(true));
  }, []);
  useEffect(() => {
    if (prefsReady && cacheReady) void SplashScreen.hideAsync().catch(() => undefined);
  }, [prefsReady, cacheReady]);
  useReminderTaps();

  // react-navigation draws the screen backgrounds and the tab bar: it gets our colors too
  const navTheme = useMemo(() => {
    const base = c.dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: c.accent,
        background: c.bg,
        card: c.surface,
        text: c.text,
        border: c.border,
      },
    };
  }, [c]);

  return (
    <PersistQueryClientProvider
      client={queryClient}
      onSuccess={() => setCacheReady(true)}
      onError={() => setCacheReady(true)}
      persistOptions={{
        persister,
        maxAge: DAY_MS,
        dehydrateOptions: {
          shouldDehydrateQuery: (query) =>
            query.state.status === "success" && query.queryKey[0] !== "quote",
        },
      }}
    >
      <ThemeProvider value={navTheme}>
        <StatusBar style={c.dark ? "light" : "dark"} />
        <OfflineBanner />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
      </ThemeProvider>
    </PersistQueryClientProvider>
  );
}
