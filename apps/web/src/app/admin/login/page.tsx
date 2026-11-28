import * as React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Banner } from "@/components/mx/banner";
import { Logo } from "@/components/shell/logo";
import { AdminLoginForm } from "@/components/pages/admin-login-form";
import { readAdminConfig } from "@/lib/admin-auth";

export const metadata: Metadata = { title: "Admin sign in", robots: { index: false, follow: false } };

/** Reads server env at request time (never baked into the build). Unconfigured means locked, never open. */
async function LoginBody() {
  await connection();
  if (!readAdminConfig()) {
    return (
      <Banner tone="warning" title="Admin login is not configured">
        <span data-testid="admin-not-configured">Set ADMIN_USERNAME, ADMIN_PASSWORD_HASH and ADMIN_SESSION_SECRET on the server. The admin area stays locked until then.</span>
      </Banner>
    );
  }
  return <AdminLoginForm />;
}

export default function Page() {
  return (
    <main id="main" className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <Link href="/" className="w-fit rounded-md" aria-label="MilestoneX home">
        <Logo />
      </Link>
      <div className="grid gap-1">
        <h1 className="font-display text-h2">Admin sign in</h1>
        <p className="text-body-sm text-muted-foreground">Platform administration. Sign in to continue.</p>
      </div>
      <React.Suspense fallback={null}>
        <LoginBody />
      </React.Suspense>
    </main>
  );
}
