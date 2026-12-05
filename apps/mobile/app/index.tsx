import { Redirect } from "expo-router";
import { useMe } from "../src/auth";
import { LoadingScreen } from "../src/LoadingScreen";
import { homeFor } from "../src/lib/roles";

/** Opens each role in its own part of the app, a guest on the welcome screen. */
export default function Index() {
  const me = useMe();
  if (me.isPending) return <LoadingScreen />;
  return <Redirect href={me.data ? homeFor(me.data.role) : "/welcome"} />;
}
