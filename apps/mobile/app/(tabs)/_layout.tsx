import { Ionicons } from "@expo/vector-icons";
import { Redirect, Tabs } from "expo-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { accountApi } from "../../src/api";
import { useMe } from "../../src/auth";
import { syncReminders } from "../../src/reminders";
import { useColors } from "../../src/theme";

/**
 * The tabs of a driver. A guest sees the map and the profile (sign in, settings, support), as on
 * the site where the map is open to everybody; the tabs that need an account are hidden.
 */
export default function TabsLayout() {
  const { t } = useTranslation();
  const c = useColors();
  const me = useMe();
  const active = useQuery({
    queryKey: ["sessions", "active"],
    queryFn: accountApi.fetchActiveSessions,
    enabled: me.data?.role === "driver",
    refetchInterval: 60_000,
  });
  useEffect(() => {
    if (active.data) void syncReminders(active.data);
  }, [active.data]);
  // an inspector or an administrator has no driver screens: the start screen sends them home
  if (me.data && me.data.role !== "driver") return <Redirect href="/" />;
  const guest = !me.data;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.textMuted,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t("nav.map"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="map-outline" size={size} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="session"
        options={{
          href: guest ? null : undefined,
          title: t("nav.session"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="time-outline" size={size} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="payments"
        options={{
          href: guest ? null : undefined,
          title: t("nav.payments"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="card-outline" size={size} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="fines"
        options={{
          href: guest ? null : undefined,
          title: t("nav.fines"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="document-text-outline" size={size} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t("nav.profile"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" size={size} color={color as string} />
          ),
        }}
      />
    </Tabs>
  );
}
