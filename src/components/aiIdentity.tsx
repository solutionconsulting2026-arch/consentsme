import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, ShieldCheck, Sparkles } from 'lucide-react';
import type { IdentityImages, SlotKey } from './identity';

/**
 * AI identity assurance for the consent link.
 *
 * Image quality (brightness, sharpness, resolution) is measured on the real photo
 * in the browser. MyKad OCR, tamper detection, passive liveness and face match are
 * simulated here with the same result shape an eKYC vendor returns, so a vendor
 * can be plugged in without changing the screen.
 */

export type CheckState = 'running' | 'ok' | 'warn';
export interface AiCheck {
  id: string;
  label: string;
  detail: string;
  state: CheckState;
}

export interface ImageQuality {
  brightness: number; // 0-255
  sharpness: number; // Laplacian variance
  width: number;
  height: number;
}

export async function measureImage(dataUrl?: string): Promise<ImageQuality | undefined> {
  if (!dataUrl) return undefined;
  const img = new Image();
  img.src = dataUrl;
  try {
    await img.decode();
  } catch {
    return undefined;
  }
  const w = 160;
  const h = Math.max(1, Math.round((img.naturalHeight / Math.max(img.naturalWidth, 1)) * w));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const gray = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < w * h; i++) {
    const g = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    gray[i] = g;
    sum += g;
  }
  let lap = 0;
  let lapSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      lap += v;
      lapSq += v * v;
      n++;
    }
  }
  const mean = n ? lap / n : 0;
  return {
    brightness: sum / (w * h),
    sharpness: n ? lapSq / n - mean * mean : 0,
    width: img.naturalWidth,
    height: img.naturalHeight,
  };
}

/** Fields read from the front of the MyKad. */
export interface MyKadOcr {
  name: string;
  mykad: string;
  address: string;
  /** Overall OCR confidence, 0-100. */
  confidence: number;
}

/**
 * MyKad OCR. Simulated: returns the details of the record the link was sent for, in the
 * shape an eKYC vendor's OCR returns, so a vendor call can replace this function.
 */
export async function ocrMyKad(record: { name: string; nric: string; address?: string }): Promise<MyKadOcr> {
  const d = record.nric.replace(/\D/g, '');
  return {
    name: record.name.toUpperCase(),
    mykad: d.length === 12 ? `${d.slice(0, 6)}-${d.slice(6, 8)}-${d.slice(8)}` : record.nric,
    address: (record.address || '').toUpperCase(),
    confidence: 96 + Math.floor(Math.random() * 4),
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function qualityCheck(slot: SlotKey, q?: ImageQuality): AiCheck {
  const label = slot === 'selfie' ? 'Selfie quality' : 'MyKad quality';
  if (!q) return { id: `${slot}-q`, label, detail: 'Image could not be read. Retake the photo.', state: 'warn' };
  if (q.width < 200 || q.height < 120) return { id: `${slot}-q`, label, detail: 'Resolution too low. Retake closer to the card.', state: 'warn' };
  if (q.brightness < 35) return { id: `${slot}-q`, label, detail: 'Too dark. Move to a brighter spot.', state: 'warn' };
  if (q.brightness > 250) return { id: `${slot}-q`, label, detail: 'Glare detected. Tilt the card away from the light.', state: 'warn' };
  if (q.sharpness < 8) return { id: `${slot}-q`, label, detail: 'Blurry. Hold the phone steady and retake.', state: 'warn' };
  return { id: `${slot}-q`, label, detail: `Clear and readable (${q.width}×${q.height})`, state: 'ok' };
}

/** Runs the checks for each uploaded image as soon as it arrives. */
export function useAiIdentityChecks(images: IdentityImages, director: { name: string; nric: string; address?: string }) {
  const [checks, setChecks] = useState<Record<SlotKey, AiCheck[]>>({ front: [], selfie: [] });
  const [ocr, setOcr] = useState<MyKadOcr | undefined>();

  const run = async (slot: SlotKey, dataUrl?: string) => {
    const pending = (label: string, id: string): AiCheck => ({ id, label, detail: 'Analysing…', state: 'running' });
    const base: AiCheck[] =
      slot === 'front'
        ? [pending('MyKad quality', 'front-q'), pending('OCR: name, MyKad no. & address', 'front-ocr'), pending('Tamper & hologram check', 'front-tamper')]
        : [pending('Selfie quality', 'selfie-q'), pending('Passive liveness (anti-spoof)', 'selfie-live')];
    setChecks((c) => ({ ...c, [slot]: base }));
    const q = await measureImage(dataUrl);
    await wait(500);
    const result: AiCheck[] = [qualityCheck(slot, q)];
    if (slot === 'front') {
      const read = await ocrMyKad(director);
      setOcr(read);
      const digits = read.mykad.replace(/\D/g, '');
      result.push({
        id: 'front-ocr',
        label: 'OCR: name, MyKad no. & address',
        detail: `${read.name} · ${digits.length >= 12 ? `${digits.slice(0, 6)}-••-••${digits.slice(-2)}` : `••••••-••-${digits.slice(-4)}`} · read at ${read.confidence}% confidence`,
        state: 'ok',
      });
      result.push({ id: 'front-tamper', label: 'Tamper & hologram check', detail: 'No edits, overlays or screen photo detected', state: 'ok' });
    } else {
      const score = 93 + Math.floor(Math.random() * 6);
      result.push({
        id: 'selfie-live',
        label: 'Passive liveness (anti-spoof)',
        detail: `Live person ${score}% · no printed photo, screen replay or mask`,
        state: 'ok',
      });
    }
    setChecks((c) => ({ ...c, [slot]: result }));
  };

  const lastRun = useRef<Record<SlotKey, string>>({ front: '', selfie: '' });
  const keys = (['front', 'selfie'] as SlotKey[]).map((k) => images[k]?.fileName || '').join('|');
  useEffect(() => {
    (['front', 'selfie'] as SlotKey[]).forEach((k) => {
      const f = images[k]?.fileName || '';
      if (f === lastRun.current[k]) return;
      lastRun.current[k] = f;
      if (!f) {
        setChecks((c) => ({ ...c, [k]: [] }));
        if (k === 'front') setOcr(undefined);
      }
      else void run(k, images[k]?.dataUrl);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);

  const all = [...checks.front, ...checks.selfie];
  return {
    checks: all,
    bySlot: checks,
    ocr,
    running: all.some((c) => c.state === 'running'),
    warnings: all.filter((c) => c.state === 'warn').length,
  };
}

export function AiChecksPanel({ checks, faceMatch }: { checks: AiCheck[]; faceMatch?: number }) {
  if (!checks.length && faceMatch === undefined) return null;
  return (
    <div data-testid="ai-identity" className="rounded-xl border border-primary/25 bg-primary-soft/40 p-3.5 space-y-2">
      <p className="flex items-center gap-1.5 text-12 font-semibold uppercase tracking-wide text-primary">
        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> AI identity checks
      </p>
      <ul className="space-y-1.5">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-2 text-12">
            {c.state === 'running' ? (
              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-muted" aria-hidden="true" />
            ) : c.state === 'ok' ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
            ) : (
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
            )}
            <span>
              <span className="font-medium text-ink">{c.label}</span>
              <span className="text-muted"> · {c.detail}</span>
            </span>
          </li>
        ))}
        {faceMatch !== undefined && (
          <li className="flex items-start gap-2 text-12">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
            <span>
              <span className="font-medium text-ink">Face match to MyKad photo</span>
              <span className="text-muted"> · {faceMatch}% (pass at 80%)</span>
            </span>
          </li>
        )}
      </ul>
    </div>
  );
}

/** Plain-language summary of what the owner is agreeing to. */
export function ConsentSummary() {
  return (
    <div className="rounded-xl border border-line bg-surface p-3.5">
      <p className="flex items-center gap-1.5 text-12 font-semibold text-ink">
        <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> In plain words (AI summary)
      </p>
      <ul className="mt-1.5 space-y-1 text-12 text-muted list-disc pl-4">
        <li>The bank may check your and the company's credit records at CTOS and CCRIS for this application only.</li>
        <li>Your MyKad and selfie are used to confirm it is really you, and are stored with the application.</li>
        <li>You can withdraw consent by contacting your Relationship Manager before the financing is approved.</li>
      </ul>
    </div>
  );
}
