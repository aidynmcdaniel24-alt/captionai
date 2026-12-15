import { redirect } from "next/navigation";

/** Usage now lives in Settings → Usage (like Claude). Keep old links working. */
export default function UsageRedirect() {
  redirect("/settings/usage");
}
