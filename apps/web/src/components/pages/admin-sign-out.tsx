"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AdminSignOut() {
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={busy}
      data-testid="admin-sign-out"
      onClick={async () => {
        setBusy(true);
        try { await fetch("/api/admin/logout", { method: "POST" }); } finally { router.replace("/admin/login");
          router.refresh(); }
      }}
    >
      <LogOut aria-hidden /> Sign out
    </Button>
  );
}
