import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, KeyRound, ScanFace, ShieldCheck, UserCheck } from 'lucide-react';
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
import { syncToLead, type LeadLink, type LeadSyncResult } from './lib/lead';

type Phase = 'verify' | 'otp' | 'consent' | 'done';
const MOBILE_RE = /^(\+?60|0)1\d{8,9}$/;

/**
 * Business owner consent opened from the CRM with ?leadid=. The owner verifies
 * with the last 4 digits of their MyKad and their mobile number (checked against
 * the values in the link when the CRM sends them), then an OTP, captures MyKad and selfie (AI
 * checks), and consents. MyKad and selfie are attached to the CRM lead, which then
 * moves to its next status unless the link says advance=0.
 */
export function LeadConsentLink({ link }: { link: LeadLink }) {
  const [phase, setPhase] = useState<Phase>('verify');
  const [name, setName] = useState(link.name);
  const [nric4, setNric4] = useState('');
  const [mobile, setMobile] = useState('');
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
  const director = { name: name.trim() || 'Business owner', nric: knownNric.length === 12 ? knownNric : nric4 };
  const ai = useAiIdentityChecks(images, director);
  const ready = identityComplete(images) && ticks.credit && ticks.pdpa && !ai.running && ai.warnings === 0;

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
      const label = { front: 'MyKad_Front', back: 'MyKad_Back', selfie: 'Selfie' } as const;
      const files = (Object.keys(label) as (keyof typeof label)[]).flatMap((k) => {
        const img = images[k];
        if (!img?.dataUrl) return [];
        const ext = img.fileName.match(/\.[A-Za-z0-9]+$/)?.[0] || '.jpg';
        return [{ fileName: `${base}_${label[k]}${ext}`, dataUrl: img.dataUrl }];
      });
      const res = await syncToLead(link.leadId, files, {
        advance: link.advance,
        fields: { directorName: name.trim(), ...(knownNric.length === 12 ? { mykadNumber: link.mykad } : {}), ekyc: 'Completed' },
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
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-bg p-3.5 text-14">
          <div>
            <dt className="text-12 text-muted">Application</dt>
            <dd className="font-medium text-ink tabular-nums" data-testid="lead-ref">{link.leadId ? `Lead ${link.leadId}` : 'Online application'}</dd>
          </div>
          {link.company && (
            <div>
              <dt className="text-12 text-muted">Company</dt>
              <dd className="font-medium text-ink">{link.company}</dd>
            </div>
          )}
          {link.amount && (
            <div>
              <dt className="text-12 text-muted">Financing</dt>
              <dd className="font-medium text-ink tabular-nums">{formatRM(link.amount)}</dd>
            </div>
          )}
        </dl>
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
                  Consent for <span className="font-semibold">{link.name}</span>. Verify it&apos;s you.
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
                <Field id="l-mobile" label={knownMobile ? `Mobile number (ending ${knownMobile.slice(-4)})` : 'Mobile number'}>
                  <input id="l-mobile" value={mobile} onChange={(e) => setMobile(e.target.value)} className={`${inputBaseClass} tabular-nums`} placeholder="012-345 6789" inputMode="tel" autoComplete="tel" />
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={requestOtp} disabled={nric4.length !== 4 || !mobile.trim()}>Request OTP</Button>
                {DEMO_MODE && (knownNric || knownMobile) && (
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
