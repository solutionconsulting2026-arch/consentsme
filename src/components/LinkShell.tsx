import React from 'react';
import { Lock } from 'lucide-react';

/** Minimal page frame for a secure link opened from an SMS. */
export function LinkShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <img src={`${import.meta.env.BASE_URL}rhb-logo.png`} alt="RHB" className="h-7 w-auto" />
          <span className="inline-flex items-center gap-1.5 text-12 font-medium text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            Secure link
          </span>
        </div>
      </header>
      <main className="flex-1 px-4 py-6">
        <div className="mx-auto max-w-2xl space-y-5">{children}</div>
      </main>
      <footer className="px-4 py-4 text-center text-12 text-muted">RHB SME Online Financing</footer>
    </div>
  );
}
