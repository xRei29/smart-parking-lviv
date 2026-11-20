import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { useMe } from "../src/auth";

/** Opens the app for a signed-in driver, the welcome screen for everybody else. */
export default function Index() {
  const me = useMe();
  if (me.isPending) {
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }
  return <Redirect href={me.data ? "/(tabs)" : "/welcome"} />;
}
