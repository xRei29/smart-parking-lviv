import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { TextInputProps } from "react-native";
import { useColors } from "./theme";

export function Button(props: {
  title: string;
  /** A picture before the text; the screen reader reads only the text. */
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  variant?: "primary" | "ghost";
  loading?: boolean;
  disabled?: boolean;
}) {
  const c = useColors();
  const primary = (props.variant ?? "primary") === "primary";
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.disabled || props.loading}
      onPress={props.onPress}
      style={[
        styles.button,
        {
          backgroundColor: primary ? c.accent : "transparent",
          borderColor: primary ? c.accent : c.border,
          opacity: props.disabled ? 0.5 : 1,
        },
      ]}
    >
      {props.loading ? (
        <ActivityIndicator color={primary ? c.accentInk : c.text} />
      ) : (
        <View style={styles.buttonRow}>
          {props.icon && (
            <Ionicons
              name={props.icon}
              size={18}
              color={primary ? c.accentInk : c.text}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          )}
          <Text style={[styles.buttonText, { color: primary ? c.accentInk : c.text }]}>
            {props.title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const c = useColors();
  const { label, ...input } = props;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.textMuted, fontSize: 13, fontWeight: "600" }}>{label}</Text>
      <TextInput
        placeholderTextColor={c.textMuted}
        {...input}
        style={[styles.input, { backgroundColor: c.muted, borderColor: c.border, color: c.text }]}
      />
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const c = useColors();
  return (
    <Text
      style={{ backgroundColor: c.dangerBg, color: c.dangerText, padding: 12, borderRadius: 10 }}
    >
      {children}
    </Text>
  );
}

/** The "back" arrow at the top left; with nowhere to go back to, it opens the welcome screen. */
export function BackButton() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("nav.back")}
      hitSlop={8}
      onPress={() => (router.canGoBack() ? router.back() : router.replace("/welcome"))}
      style={{ width: 44, height: 44, justifyContent: "center", marginLeft: -8 }}
    >
      <Ionicons name="arrow-back" size={26} color={c.text} />
    </Pressable>
  );
}

/** "No account yet? Register" under a form, as on the site. */
export function SwitchLink(props: { text: string; link: string; onPress: () => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      <Text style={{ color: c.textMuted }}>{props.text}</Text>
      <Pressable
        accessibilityRole="link"
        onPress={props.onPress}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <Text style={{ color: c.accent, fontWeight: "700", textDecorationLine: "underline" }}>
          {props.link}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  buttonRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  buttonText: { fontSize: 16, fontWeight: "700" },
  input: { minHeight: 52, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, fontSize: 16 },
});
