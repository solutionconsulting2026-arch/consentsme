import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImageUp, RotateCcw, ScanFace, X } from 'lucide-react';

function readFile(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

export type CameraMode = 'selfie' | 'card';

/** Prompts for the guided selfie. Shown in turn before the photo is taken automatically. */
const LIVENESS_STEPS = ['Look straight at the camera', 'Blink slowly', 'Smile'];
const STEP_MS = 1300;
const MAX_DIM = 1280;

/**
 * Full-screen camera for a phone: front camera with an oval face guide and a short
 * guided liveness sequence for the selfie, rear camera with a MyKad frame for the card.
 * Falls back to the phone's own camera / gallery picker when the camera can't be opened.
 */
export function CameraCapture({
  mode,
  title,
  onCapture,
  onClose,
}: {
  mode: CameraMode;
  title: string;
  onCapture: (dataUrl: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [step, setStep] = useState(-1); // -1 = not started, 0..n-1 = liveness prompt
  const selfie = mode === 'selfie';

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setReady(false);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    setShot(null);
    setStep(-1);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot open the camera here.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: selfie ? 'user' : { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }
      setReady(true);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      setError(
        name === 'NotAllowedError'
          ? 'Camera access was blocked. Allow the camera for this site in your browser settings, or use your phone camera below.'
          : 'The camera could not be opened. Use your phone camera below.'
      );
    }
  }, [selfie]);

  useEffect(() => {
    void start();
    return stop;
  }, [start, stop]);

  // Lock page scroll while the camera is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const grab = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const scale = Math.min(1, MAX_DIM / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    setShot(canvas.toDataURL('image/jpeg', 0.88));
    stop();
  }, [stop]);

  // Guided liveness: walk through the prompts, then take the photo
  useEffect(() => {
    if (step < 0) return;
    if (step >= LIVENESS_STEPS.length) {
      grab();
      return;
    }
    const t = setTimeout(() => setStep((s) => s + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [step, grab]);

  const pickFile = async (file?: File) => {
    if (!file) return;
    const dataUrl = await readFile(file);
    if (dataUrl) {
      stop();
      setShot(dataUrl);
    }
  };

  const prompt = step >= 0 && step < LIVENESS_STEPS.length ? LIVENESS_STEPS[step] : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white sm:m-auto sm:h-[min(680px,90vh)] sm:w-[min(560px,92vw)] sm:overflow-hidden sm:rounded-2xl sm:shadow-[0_0_0_100vmax_rgba(0,0,0,0.6)]"
      data-testid="camera"
    >
      <header className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3">
        <p className="text-16 font-semibold">{title}</p>
        <button
          type="button"
          onClick={() => {
            stop();
            onClose();
          }}
          aria-label="Close camera"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      <div className="relative flex-1 overflow-hidden">
        {shot ? (
          <img src={shot} alt={`${title} preview`} className="h-full w-full object-contain" />
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`h-full w-full object-cover ${selfie ? '-scale-x-100' : ''}`}
            />
            {ready && <Guide selfie={selfie} active={step >= 0} />}
            {!ready && !error && (
              <p className="absolute inset-0 flex items-center justify-center text-14 text-white/70">Opening camera…</p>
            )}
            {error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center">
                <Camera className="h-10 w-10 text-white/60" aria-hidden="true" />
                <p className="text-14 text-white/80" role="alert">
                  {error}
                </p>
              </div>
            )}
          </>
        )}
      </div>

      <footer className="space-y-3 px-4 pt-4 pb-[max(env(safe-area-inset-bottom),20px)]">
        {shot ? (
          <>
            <p className="text-center text-14 text-white/80">
              {selfie ? 'Is your whole face clear and well lit?' : 'Are all four corners visible and the text sharp?'}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void start()}
                className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-white/10 text-16 font-medium"
              >
                <RotateCcw className="h-5 w-5" aria-hidden="true" /> Retake
              </button>
              <button
                type="button"
                onClick={() => onCapture(shot)}
                className="min-h-[52px] rounded-xl bg-primary text-16 font-semibold"
                data-testid="camera-use"
              >
                Use photo
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="min-h-[24px] text-center text-16 font-medium" aria-live="assertive" data-testid="camera-prompt">
              {error
                ? ''
                : prompt ??
                  (selfie
                    ? 'Fit your face inside the oval, in good light'
                    : 'Place your MyKad inside the frame, on a dark surface')}
            </p>
            {!error && (
              <div className="flex items-center justify-center">
                <button
                  type="button"
                  disabled={!ready || step >= 0}
                  onClick={() => (selfie ? setStep(0) : grab())}
                  aria-label={selfie ? 'Start selfie check' : 'Take photo'}
                  className="flex h-[76px] w-[76px] items-center justify-center rounded-full border-4 border-white bg-white/20 disabled:opacity-40"
                  data-testid="camera-shutter"
                >
                  {selfie ? <ScanFace className="h-8 w-8" aria-hidden="true" /> : <span className="h-14 w-14 rounded-full bg-white" />}
                </button>
              </div>
            )}
            <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 text-14 text-white/80 underline-offset-4 hover:underline">
              <ImageUp className="h-4 w-4" aria-hidden="true" />
              {error ? 'Use phone camera' : 'Use phone camera or gallery instead'}
              <input
                type="file"
                accept="image/*"
                capture={selfie ? 'user' : 'environment'}
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void pickFile(f);
                }}
              />
            </label>
          </>
        )}
      </footer>
    </div>
  );
}

/** Oval face guide or MyKad-shaped frame, with the area outside dimmed. */
function Guide({ selfie, active }: { selfie: boolean; active: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
      {selfie ? (
        <div
          className={`aspect-[3/4] w-[68%] max-w-[320px] rounded-[50%] border-4 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] transition-colors ${
            active ? 'border-success animate-pulse' : 'border-white/90'
          }`}
        />
      ) : (
        // MyKad is ID-1 size: 85.6 x 54 mm
        <div className="relative aspect-[85.6/54] w-[88%] max-w-[480px] rounded-2xl border-2 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]">
          {['left-0 top-0 border-l-4 border-t-4 rounded-tl-2xl', 'right-0 top-0 border-r-4 border-t-4 rounded-tr-2xl', 'left-0 bottom-0 border-l-4 border-b-4 rounded-bl-2xl', 'right-0 bottom-0 border-r-4 border-b-4 rounded-br-2xl'].map(
            (c) => (
              <span key={c} className={`absolute h-8 w-8 border-primary ${c}`} />
            )
          )}
        </div>
      )}
    </div>
  );
}
