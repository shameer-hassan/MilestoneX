import { AppShell } from "@/components/shell/app-shell";

/** Dashboard-style routes share the application shell (top bar, sidebar, mobile drawer). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
