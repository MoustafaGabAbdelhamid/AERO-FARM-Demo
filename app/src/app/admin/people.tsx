import { Redirect } from "expo-router";

// The old address of the admin's people page: links to it still work.
export default function Old() {
  return <Redirect href="/people" />;
}
