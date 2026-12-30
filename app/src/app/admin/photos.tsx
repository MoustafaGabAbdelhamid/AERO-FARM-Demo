import { Redirect } from "expo-router";

// The old address of the admin's reports page: links to it still work.
export default function Old() {
  return <Redirect href="/reports" />;
}
