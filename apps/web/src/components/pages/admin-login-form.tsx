"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@/components/mx/banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/mx/form-field";

export function AdminLoginForm() {
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | undefined>();
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (res.ok) {
        router.replace("/admin");
        router.refresh();
        return;
      }
      setError(res.status === 429 ? "Too many attempts. Try again later." : res.status === 503 ? "Admin login is not configured." : "Wrong username or password.");
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4" data-testid="admin-login-form">
      <FormField label="Username" required>
        {(p) => <Input {...p} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" data-testid="admin-username" />}
      </FormField>
      <FormField label="Password" required>
        {(p) => <Input {...p} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" data-testid="admin-password" />}
      </FormField>
      {error ? (
        <Banner tone="danger" title="Sign-in failed">
          <span data-testid="admin-login-error">{error}</span>
        </Banner>
      ) : null}
      <Button type="submit" disabled={busy || !username || !password} data-testid="admin-login-submit">
        {busy ? "Signing in..." : "Sign in"}
      </Button>
    </form>
  );
}
