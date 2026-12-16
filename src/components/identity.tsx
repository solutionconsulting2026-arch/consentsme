import { useRef, useState } from 'react';
import { Camera, CheckCircle2, CreditCard, RotateCcw, ScanFace, Sparkles, Upload } from 'lucide-react';
import { Button } from '../components/Button';
import { CameraCapture } from './CameraCapture';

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

export type SlotKey = 'front' | 'selfie';
export type IdentityImages = Partial<Record<SlotKey, { fileName: string; dataUrl?: string }>>;

/** Phone or tablet (touch, coarse pointer): camera for both. Computer: upload MyKad, webcam selfie. */
export const isTouchDevice = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent));

const SLOTS: { key: SlotKey; label: string; hint: string; webHint: string }[] = [
  { key: 'front', label: 'MyKad', hint: 'Front of the card · rear camera', webHint: 'Front of the card · photo or scan (JPG, PNG)' },
  { key: 'selfie', label: 'Selfie (liveness)', hint: 'Look, blink, smile', webHint: 'Webcam · look, blink, smile' },
];

export const identityComplete = (images: IdentityImages, only?: SlotKey[]) =>
  SLOTS.filter((s) => !only || only.includes(s.key)).every((s) => images[s.key]?.fileName);

/**
 * MyKad (front) and selfie. On a phone both use the camera; on a computer the MyKad is
 * uploaded as a file and the selfie is taken with the webcam.
 */
export function IdentityCapture({
  name,
  images,
  onChange,
  only,
}: {
  name: string;
  images: IdentityImages;
  onChange: (next: IdentityImages) => void;
  /** Show only these slots (e.g. ['front'] for the MyKad step, ['selfie'] for facial recognition). */
  only?: SlotKey[];
}) {
  const slots = SLOTS.filter((s) => !only || only.includes(s.key));
  const set = (key: SlotKey, value?: { fileName: string; dataUrl?: string }) => onChange({ ...images, [key]: value });

  const fillSample = () => {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const sample: IdentityImages = {
      front: { fileName: `${slug}_mykad.jpg`, dataUrl: sampleImage('MYKAD', name) },
      selfie: { fileName: `${slug}_selfie.jpg`, dataUrl: sampleImage('SELFIE', name) },
    };
    onChange({ ...images, ...Object.fromEntries(slots.map((s) => [s.key, sample[s.key]])) });
  };

  const complete = identityComplete(images, only);
  const [open, setOpen] = useState<SlotKey | null>(null);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'owner';
  const openSlot = SLOTS.find((s) => s.key === open);
  const done = slots.filter((s) => images[s.key]?.fileName).length;
  const [touch] = useState(isTouchDevice);
  const fileRef = useRef<HTMLInputElement>(null);
  const extOf = (dataUrl: string) => {
    const mime = dataUrl.slice(5, dataUrl.indexOf(';'));
    return mime === 'image/png' ? 'png' : mime === 'image/svg+xml' ? 'svg' : mime === 'image/webp' ? 'webp' : mime === 'application/pdf' ? 'pdf' : 'jpg';
  };
  const choose = (key: SlotKey) => {
    if (key === 'front' && !touch) fileRef.current?.click();
    else setOpen(key);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-14 font-medium text-ink">{slots.length === 1 ? slots[0].label.replace(' (liveness)', '') : 'Identity verification'}</p>
          <p className="text-12 text-muted">{done} of {slots.length}{slots.length > 1 ? ' · takes about a minute' : ''}</p>
        </div>
        {DEMO_MODE && !complete && (
          <Button variant="secondary" size="sm" onClick={fillSample}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {slots.length === 1 ? `Use sample ${slots[0].key === 'front' ? 'MyKad' : 'selfie'}` : 'Use sample MyKad & selfie'}
          </Button>
        )}
      </div>
      <ol className="space-y-2.5">
        {slots.map((slot, i) => {
          const img = images[slot.key];
          const Icon = slot.key === 'selfie' ? ScanFace : CreditCard;
          return (
            <li key={slot.key}>
              <button
                type="button"
                onClick={() => choose(slot.key)}
                aria-label={`${img?.fileName ? 'Retake' : 'Take'} ${slot.label} for ${name}`}
                className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors min-h-[72px] ${
                  img?.fileName ? 'border-success/40 bg-success/5' : 'border-line bg-surface hover:border-primary'
                }`}
              >
                <span
                  className={`relative flex h-14 shrink-0 items-center justify-center overflow-hidden bg-primary-soft text-primary ${
                    slot.key === 'selfie' ? 'w-14 rounded-full' : 'w-[72px] rounded-lg'
                  }`}
                >
                  {img?.dataUrl ? (
                    <img src={img.dataUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-14 font-semibold text-ink">
                    {slots.length > 1 ? `${i + 1}. ` : ''}{slot.label.replace(' (liveness)', '')}
                    <span className="text-danger" aria-hidden="true">&nbsp;*</span>
                  </span>
                  <span className="flex items-center gap-1 truncate text-12 text-muted">
                    {img?.fileName ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />
                        <span className="text-success">Captured</span>
                      </>
                    ) : (
                      touch ? slot.hint : slot.webHint
                    )}
                  </span>
                </span>
                <span
                  className={`flex h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-14 whitespace-nowrap font-medium ${
                    img?.fileName ? 'text-muted' : 'bg-primary text-white'
                  }`}
                >
                  {img?.fileName ? (
                    <>
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span className="hidden sm:inline">Retake</span>
                    </>
                  ) : (
                    slot.key === 'front' && !touch ? (
                      <>
                        <Upload className="h-4 w-4" aria-hidden="true" /> Upload
                      </>
                    ) : (
                      <>
                        <Camera className="h-4 w-4" aria-hidden="true" /> {slot.key === 'selfie' ? (touch ? 'Start' : 'Open webcam') : 'Scan'}
                      </>
                    )
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label={`Upload MyKad for ${name}`}
        data-testid="mykad-upload"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const dataUrl = await readFile(file);
          if (dataUrl) set('front', { fileName: `${slug}_mykad.${extOf(dataUrl)}`, dataUrl });
        }}
      />
      {!touch && slots.some((s) => s.key === 'front') && !images.front?.fileName && (
        <p className="text-12 text-muted">
          No scan to hand?{' '}
          <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => setOpen('front')}>
            Hold your MyKad up to the webcam
          </button>
        </p>
      )}
      {openSlot && (
        <CameraCapture
          mode={openSlot.key === 'selfie' ? 'selfie' : 'card'}
          title={openSlot.label}
          onClose={() => setOpen(null)}
          onCapture={(dataUrl) => {
            const suffix = openSlot.key === 'selfie' ? 'selfie' : 'mykad';
            set(openSlot.key, { fileName: `${slug}_${suffix}.${extOf(dataUrl)}`, dataUrl });
            setOpen(null);
          }}
        />
      )}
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
