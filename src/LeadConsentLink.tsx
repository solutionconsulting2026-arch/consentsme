import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, FileText, KeyRound, ScanFace, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import { LinkShell } from './components/LinkShell';
import { Notice } from './components/Notice';
import { Button } from './components/Button';
import { Field, inputBaseClass } from './components/Field';
import { OtpInput } from './components/OtpInput';
import {
  ConsentTicks,
  IdentityCapture,
  MAX_FACE_MATCH_ATTEMPTS,
  identityComplete,
  maskMobile,
  mobileDigits,
  DEMO_MODE,
  runFaceMatch,
  type IdentityImages,
} from './components/identity';
import { AiChecksPanel, ConsentSummary, useAiIdentityChecks } from './components/aiIdentity';
import { formatRM } from './lib/format';
import { PRIMARY_DIRECTOR, syncToLead, type LeadLink, type LeadSyncResult } from './lib/lead';

type Phase = 'verify' | 'otp' | 'consent' | 'done';
const MOBILE_RE = /^(\+?60|0)1\d{8,9}$/;

/**
 * Business owner consent opened from the CRM with ?leadid=. Name and mobile come
 * pre-filled (the primary contact director when the link names no one); the owner
 * confirms with the last 4 digits of their MyKad and an OTP, uploads or scans the
 * MyKad and takes a selfie (AI checks, OCR), confirms the details read from the
 * MyKad, and consents.
 *
 * MyKad and selfie go to the CRM's DMS; the update then carries the details and
 * both file IDs (MyKad -> Lea_ex11_19, selfie -> Lea_ex11_22), which maps the
 * documents to their fields and moves the lead on (unless the link says advance=0).
 */
export function LeadConsentLink({ link }: { link: LeadLink }) {
  const [phase, setPhase] = useState<Phase>('verify');
  const [name, setName] = useState(link.name);
  const [nric4, setNric4] = useState('');
  const [mobile, setMobile] = useState(link.mobile);
  const [details, setDetails] = useState({ name: '', mykad: '', address: '', email: link.email });
  const [otpSent, setOtpSent] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [images, setImages] = useState<IdentityImages>({});
  const [ticks, setTicks] = useState({ credit: false, pdpa: false });
  const [attempts, setAttempts] = useState(0);
  const [faceMatch, setFaceMatch] = useState<number | undefined>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LeadSyncResult | null>(null);

  const knownNric = link.mykad.replace(/\D/g, '');
  const knownMobile = link.mobile.trim() ? mobileDigits(link.mobile) : '';
  const isPrimary = link.name.toLowerCase() === PRIMARY_DIRECTOR.name.toLowerCase();
  const director = {
    name: name.trim() || 'Business owner',
    nric: knownNric.length === 12 ? knownNric : nric4,
    address: isPrimary ? PRIMARY_DIRECTOR.address : '',
  };
  const ai = useAiIdentityChecks(images, director);

  // Pre-fill the confirmation card from the MyKad OCR as soon as it is read.
  useEffect(() => {
    if (ai.ocr) setDetails((d) => ({ ...d, name: ai.ocr!.name, mykad: ai.ocr!.mykad, address: ai.ocr!.address || d.address }));
  }, [ai.ocr]);

  const detailsOk = !!ai.ocr && details.name.trim().length >= 3 && details.mykad.replace(/\D/g, '').length === 12;
  const ready = identityComplete(images) && detailsOk && ticks.credit && ticks.pdpa && !ai.running && ai.warnings === 0;

  const requestOtp = () => {
    if (name.trim().length < 3) return setError('Enter your full name as on MyKad.');
    if (!/^\d{4}$/.test(nric4)) return setError('Enter the last 4 digits of your MyKad.');
    if (knownNric.length >= 4 && nric4 !== knownNric.slice(-4)) return setError('Last 4 digits of MyKad do not match our record.');
    if (!MOBILE_RE.test(mobile.replace(/[\s-]/g, ''))) return setError('Enter a Malaysian mobile number, e.g. 012-345 6789.');
    if (knownMobile && mobileDigits(mobile) !== knownMobile) return setError('This mobile number does not match our record.');
    setError(null);
    setOtpSent(String(100000 + Math.floor(Math.random() * 900000)));
    setPhase('otp');
  };

  useEffect(() => {
    if (phase === 'otp' && otpSent && otp === otpSent) setPhase('consent');
  }, [otp, otpSent, phase]);

  const giveConsent = async () => {
    setRunning(true);
    setError(null);
    try {
      const score = await runFaceMatch();
      setFaceMatch(score);
      setAttempts((n) => n + 1);
      const base = name.trim().replace(/[^A-Za-z0-9]+/g, '_') || 'Owner';
      const label = { front: ['MyKad', 'mykadFileId'], selfie: ['Selfie', 'selfieFileId'] } as const;
      const files = (Object.keys(label) as (keyof typeof label)[]).flatMap((k) => {
        const img = images[k];
        if (!img?.dataUrl) return [];
        const ext = img.fileName.match(/\.[A-Za-z0-9]+$/)?.[0] || '.jpg';
        return [{ fileName: `${base}_${label[k][0]}${ext}`, dataUrl: img.dataUrl, field: label[k][1] }];
      });
      const res = await syncToLead(link.leadId, files, {
        advance: link.advance,
        fields: {
          directorName: details.name.trim(),
          mykadNumber: details.mykad.trim(),
          address: details.address.trim(),
          contactNumber: mobile.trim(),
          secondaryEmail: details.email.trim(),
          ekyc: 'Completed',
        },
      });
      setResult(res);
      setPhase('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record your consent. Please try again.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <LinkShell>
      <section className="rounded-card border border-line bg-surface p-5 sm:p-6 space-y-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary">
            <UserCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-22 font-semibold text-ink">Business owner consent</h1>
            <p className="text-12 text-muted">Secure link from your RHB Relationship Manager</p>
          </div>
        </div>
        <div className="rounded-xl bg-bg p-3.5 space-y-3" data-testid="application">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-12 text-muted">Application</p>
              <p className="text-16 font-semibold text-ink">{link.app}</p>
              <p className="text-14 font-medium text-ink">{link.company}</p>
            </div>
            {link.leadId && (
              <span className="shrink-0 rounded-full bg-surface px-2.5 py-1 text-12 text-muted tabular-nums" data-testid="lead-ref">
                Ref {link.leadId}
              </span>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-3 text-14">
            <div>
              <dt className="text-12 text-muted">Business owner</dt>
              <dd className="font-medium text-ink">{name.trim() || 'Business owner'}</dd>
              {link.role && <dd className="text-12 text-muted">{link.role}{isPrimary ? ' · primary contact' : ''}</dd>}
            </div>
            {link.product && (
              <div>
                <dt className="text-12 text-muted">Facility</dt>
                <dd className="font-medium text-ink">{link.product}</dd>
              </div>
            )}
            {link.amount && (
              <div>
                <dt className="text-12 text-muted">Financing</dt>
                <dd className="font-medium text-ink tabular-nums">{formatRM(link.amount)}</dd>
              </div>
            )}
          </dl>
        </div>
      </section>

      {phase === 'done' && result ? (
        <Notice
          tone={result.failed.length || result.statusError ? 'warning' : 'success'}
          title="Consent received"
          text={
            result.notLinked
              ? `Thank you, ${name.trim()}. Your identity is verified and your consent is recorded. You can close this page.`
              : result.failed.length || result.statusError
              ? `Your consent is recorded. ${result.failed.length ? `${result.failed.length} file(s) could not reach the bank yet. ` : ''}${result.statusError ? 'Your RM will complete the update. ' : ''}`
              : `Thank you, ${name.trim()}. Your MyKad and selfie are with your RM${result.statusName ? ` and your application is now at "${result.statusName}"` : ''}. You can close this page.`
          }
        />
      ) : (
        <section className="rounded-card border border-line bg-surface p-5 sm:p-6 space-y-4">
          <ol className="grid grid-cols-3 gap-2" aria-label="Consent steps">
            {[
              { key: 'verify', icon: KeyRound, label: 'Verify' },
              { key: 'otp', icon: ShieldCheck, label: 'OTP' },
              { key: 'consent', icon: ScanFace, label: 'Consent' },
            ].map(({ key, icon: Icon, label }, i) => {
              const order = ['verify', 'otp', 'consent'];
              const active = order.indexOf(phase) >= i;
              return (
                <li
                  key={key}
                  className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-12 font-medium ${
                    active ? 'bg-primary-soft text-primary' : 'bg-bg text-muted'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </li>
              );
            })}
          </ol>

          {phase === 'verify' && (
            <>
              {link.name ? (
                <p className="text-14 text-ink">
                  Hi <span className="font-semibold">{link.name}</span>, confirm it&apos;s you with your MyKad and mobile number.
                </p>
              ) : (
                <Field id="l-name" label="Full name (as on MyKad)">
                  <input id="l-name" value={name} onChange={(e) => setName(e.target.value)} className={inputBaseClass} autoComplete="name" />
                </Field>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field id="l-nric" label="Last 4 digits of MyKad">
                  <input
                    id="l-nric"
                    value={nric4}
                    onChange={(e) => setNric4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className={`${inputBaseClass} tabular-nums tracking-[0.4em]`}
                    placeholder="••••"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                  />
                </Field>
                <Field id="l-mobile" label="Mobile number" hint={knownMobile ? 'Pre-filled from your application. The OTP goes here.' : undefined}>
                  <input id="l-mobile" value={mobile} onChange={(e) => setMobile(e.target.value)} className={`${inputBaseClass} tabular-nums`} placeholder="012-345 6789" inputMode="tel" autoComplete="tel" />
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={requestOtp} disabled={nric4.length !== 4 || !mobile.trim()}>Request OTP</Button>
                {DEMO_MODE && knownNric && nric4 !== knownNric.slice(-4) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (knownNric) setNric4(knownNric.slice(-4));
                      if (knownMobile) setMobile(link.mobile);
                    }}
                  >
                    Fill demo details
                  </Button>
                )}
              </div>
            </>
          )}

          {phase === 'otp' && (
            <div className="space-y-2">
              <p className="text-12 text-muted">
                Enter the 6-digit OTP sent to {maskMobile(mobile)}.{' '}
                <span className="font-medium text-primary" data-testid="demo-otp">Demo OTP: {otpSent}</span>
              </p>
              <OtpInput value={otp} onChange={setOtp} idPrefix="lead-otp" error={otp.length === 6 && otp !== otpSent ? 'Incorrect OTP.' : undefined} />
            </div>
          )}

          {phase === 'consent' && (
            <>
              <p className="flex items-center gap-2 text-12 text-success">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> OTP verified
              </p>
              <IdentityCapture name={director.name} images={images} onChange={setImages} />
              <AiChecksPanel checks={ai.checks} faceMatch={faceMatch} />
              {ai.ocr && (
                <div className="rounded-xl border border-line p-3.5 space-y-3" data-testid="mykad-details">
                  <div>
                    <p className="flex items-center gap-1.5 text-14 font-semibold text-ink">
                      <FileText className="h-4 w-4 text-primary" aria-hidden="true" /> Confirm your details
                    </p>
                    <p className="flex items-center gap-1 text-12 text-muted">
                      <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> Read from your MyKad by AI. Correct anything that is wrong.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field id="d-name" label="Full name (as on MyKad)">
                      <input id="d-name" value={details.name} onChange={(e) => setDetails((d) => ({ ...d, name: e.target.value }))} className={inputBaseClass} autoComplete="off" />
                    </Field>
                    <Field id="d-mykad" label="MyKad number">
                      <input id="d-mykad" value={details.mykad} onChange={(e) => setDetails((d) => ({ ...d, mykad: e.target.value.replace(/[^\d-]/g, '').slice(0, 14) }))} className={`${inputBaseClass} tabular-nums`} inputMode="numeric" autoComplete="off" />
                    </Field>
                    <div className="sm:col-span-2">
                      <Field id="d-address" label="Address (as on MyKad)">
                        <textarea id="d-address" rows={2} value={details.address} onChange={(e) => setDetails((d) => ({ ...d, address: e.target.value }))} className={`${inputBaseClass} h-auto py-2.5`} />
                      </Field>
                    </div>
                    <Field id="d-mobile" label="Contact number">
                      <input id="d-mobile" value={mobile} disabled className={`${inputBaseClass} tabular-nums`} />
                    </Field>
                    <Field id="d-email" label="Email">
                      <input id="d-email" type="email" value={details.email} onChange={(e) => setDetails((d) => ({ ...d, email: e.target.value }))} className={inputBaseClass} autoComplete="email" placeholder="name@company.com" />
                    </Field>
                  </div>
                </div>
              )}
              {ai.warnings > 0 && <p className="text-12 text-warning">Retake the photo flagged above before you continue.</p>}
              <ConsentSummary />
              <ConsentTicks values={ticks} onChange={(v) => setTicks((t) => ({ ...t, ...v }))} idPrefix="lead" />
              {attempts >= MAX_FACE_MATCH_ATTEMPTS ? (
                <p className="text-14 text-danger">Face match failed twice. Please visit an RHB branch to give consent manually.</p>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <Button loading={running} disabled={!ready} onClick={giveConsent} data-testid="give-consent">
                    <ScanFace className="h-4 w-4" aria-hidden="true" />
                    {running ? 'AI face match & sending to your RM…' : 'Verify & give consent'}
                  </Button>
                  <span className="text-12 text-muted">Face match attempt {attempts + 1} of {MAX_FACE_MATCH_ATTEMPTS}</span>
                </div>
              )}
            </>
          )}

          {error && (
            <p role="alert" className="text-12 font-medium text-danger">
              {error}
            </p>
          )}
          <p className="flex items-center gap-1.5 text-12 text-muted">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            Link valid for 5 days from the SMS
          </p>
        </section>
      )}
    </LinkShell>
  );
}
