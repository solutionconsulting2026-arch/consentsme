import React from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

export function Notice({
  tone,
  title,
  text,
  action,
}: {
  tone: 'success' | 'warning' | 'danger';
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  const Icon = tone === 'success' ? CheckCircle2 : AlertCircle;
  const color = tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-danger';
  return (
    <section className="rounded-card border border-line bg-surface p-6 text-center space-y-3" role="status">
      <Icon className={`mx-auto h-8 w-8 ${color}`} aria-hidden="true" />
      <p className="text-16 font-semibold text-ink">{title}</p>
      <p className="text-14 text-muted">{text}</p>
      {action}
    </section>
  );
}
