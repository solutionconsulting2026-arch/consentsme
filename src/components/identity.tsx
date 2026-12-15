import { Camera, CheckCircle2, ScanFace, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '../components/Button';

export { DEMO_MODE } from '../lib/format';
import { DEMO_MODE } from '../lib/format';

/** Consent links expire 5 days after the SMS is sent (SME Online Financing RM guide). */
export const CONSENT_WINDOW_MS = 5 * 24 * 60 * 60 * 1000;
export const MAX_FACE_MATCH_ATTEMPTS = 2;

export const CREDIT_TEXT =
  'I authorise RHB Bank to obtain and verify credit information on me and the company from CTOS, CCRIS (Bank Negara Malaysia) and other credit reporting agencies for this financing application.';
export const PDPA_TEXT =
  'I have read the RHB Group Privacy Notice and agree to the processing of my personal data under the Personal Data Protection Act 2010.';

export const last4 = (nric: string) => nric.replace(/\D/g, '').slice(-4);
export const groupRef = (ref?: string) => (ref || '').replace(/(\d{4})(?=\d)/g, '$1 ');
export { maskMobile } from '../lib/format';
/** Malaysian mobile digits, normalised to a leading 0 (+60 12… -> 012…). */
export const mobileDigits = (v?: string) =>
  (v || '').replace(/\D/g, '').replace(/^60/, '0').replace(/^(?!0)/, '0');

/** Simulated liveness + face match of the selfie against the MyKad photo. */
export async function runFaceMatch(): Promise<number> {
  await new Promise((r) => setTimeout(r, 1400));
  return 90 + Math.floor(Math.random() * 9);
}

export function readFile(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

function sampleImage(label: string, name: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="100%" height="100%" rx="12" fill="#E6F0FA"/><rect x="12" y="12" width="296" height="176" rx="8" fill="#FFFFFF" stroke="#0057A8" stroke-width="2"/><text x="24" y="48" font-family="sans-serif" font-size="14" font-weight="bold" fill="#0057A8">${label}</text><text x="24" y="88" font-family="sans-serif" font-size="13" fill="#1D1F24">${name}</text></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

export type SlotKey = 'front' | 'back' | 'selfie';
export type IdentityImages = Partial<Record<SlotKey, { fileName: string; dataUrl?: string }>>;

const SLOTS: { key: SlotKey; label: string; capture: 'user' | 'environment' }[] = [
  { key: 'front', label: 'MyKad front', capture: 'environment' },
  { key: 'back', label: 'MyKad back', capture: 'environment' },
  { key: 'selfie', label: 'Selfie (liveness)', capture: 'user' },
];

export const identityComplete = (images: IdentityImages) => SLOTS.every((s) => images[s.key]?.fileName);

/** MyKad front, back and selfie, captured with the phone camera. */
export function IdentityCapture({
  name,
  images,
  onChange,
}: {
  name: string;
  images: IdentityImages;
  onChange: (next: IdentityImages) => void;
}) {
  const set = (key: SlotKey, value?: { fileName: string; dataUrl?: string }) => onChange({ ...images, [key]: value });

  const fillSample = () => {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    onChange({
      front: { fileName: `${slug}_mykad_front.jpg`, dataUrl: sampleImage('MYKAD FRONT', name) },
      back: { fileName: `${slug}_mykad_back.jpg`, dataUrl: sampleImage('MYKAD BACK', name) },
      selfie: { fileName: `${slug}_selfie.jpg`, dataUrl: sampleImage('SELFIE', name) },
    });
  };

  const complete = identityComplete(images);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-14 font-medium text-ink">Identity verification</p>
        {DEMO_MODE && !complete && (
          <Button variant="secondary" size="sm" onClick={fillSample}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Use sample MyKad &amp; selfie
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {SLOTS.map((slot) => {
          const img = images[slot.key];
          return (
            <div key={slot.key} className="rounded-xl border border-line bg-bg/40 p-3 space-y-2">
              <span className="text-12 font-medium text-ink block">
                {slot.label} <span className="text-danger">*</span>
              </span>
              {img?.fileName ? (
                <div className="space-y-2">
                  {img.dataUrl && (
                    <img src={img.dataUrl} alt={`${slot.label} for ${name}`} className="h-20 w-full rounded-lg object-cover" />
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 min-w-0 text-12 text-ink">
                      <CheckCircle2 className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
                      <span className="truncate">{img.fileName}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => set(slot.key)}
                      aria-label={`Remove ${slot.label} for ${name}`}
                      className="p-1.5 text-muted hover:text-danger"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                <label className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line bg-surface px-3 text-12 font-medium text-primary hover:border-primary">
                  {slot.key === 'selfie' ? (
                    <ScanFace className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Camera className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{slot.key === 'selfie' ? 'Take selfie' : 'Take photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture={slot.capture}
                    aria-label={`${slot.label} for ${name}`}
                    className="sr-only"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) set(slot.key, { fileName: file.name, dataUrl: await readFile(file) });
                    }}
                  />
                </label>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ConsentTicks({
  values,
  onChange,
  idPrefix,
}: {
  values: { credit: boolean; pdpa: boolean };
  onChange: (v: Partial<{ credit: boolean; pdpa: boolean }>) => void;
  idPrefix: string;
}) {
  const items = [
    ['credit', 'Credit checks (CTOS & CCRIS)', CREDIT_TEXT],
    ['pdpa', 'Privacy notice (PDPA 2010)', PDPA_TEXT],
  ] as const;
  return (
    <div className="space-y-2">
      {items.map(([key, title, text]) => (
        <label
          key={key}
          htmlFor={`${idPrefix}-${key}`}
          className="flex items-start gap-3 rounded-xl border border-line bg-bg/40 p-3 cursor-pointer"
        >
          <input
            id={`${idPrefix}-${key}`}
            type="checkbox"
            checked={values[key]}
            onChange={(e) => onChange({ [key]: e.target.checked })}
            className="mt-1 h-4 w-4 rounded border-line text-primary focus:ring-primary"
          />
          <span>
            <span className="text-14 font-semibold text-ink">
              {title}
              <span className="text-danger ml-1" aria-hidden="true">
                *
              </span>
            </span>
            <span className="block text-12 text-muted mt-0.5">{text}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
