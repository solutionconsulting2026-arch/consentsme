import { AiChecksPanel, ConsentSummary, useAiIdentityChecks } from './components/aiIdentity';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Clock, KeyRound, ScanFace, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import { data as api, DataError as ApiClientError } from './lib/data';
import { CRM_STAGE, applicationCrmContext, syncCrmLead, type CrmDocument } from './lib/crm';
import { formatRM, maskNRIC } from './lib/format';
import type { TrackedApplication } from './types';
import { LinkShell } from './components/LinkShell';
import { Notice } from './components/Notice';
import { Button } from './components/Button';
import { Field, inputBaseClass } from './components/Field';
import { OtpInput } from './components/OtpInput';
import {
  CONSENT_WINDOW_MS,
  ConsentTicks,
  DEMO_MODE,
  IdentityCapture,
  MAX_FACE_MATCH_ATTEMPTS,
  groupRef,
  identityComplete,
  last4,
  maskMobile,
  mobileDigits,
  runFaceMatch,
  type IdentityImages,
} from './components/identity';

type Phase = 'verify' | 'otp' | 'consent' | 'done';

/**
 * Consent link the RM sends from the CRM to each business owner (SMS with a 16-digit
 * reference ID). The director verifies mobile + reference ID + last 4 MyKad digits,
 * enters an OTP, captures MyKad and selfie, consents to credit checks and PDPA and
 * passes a face match. Works on the director's own phone: all state is on the
 * application record, not in the applicant's browser.
 */
export function DirectorConsentLink() {
  const { ref = '', directorId = '' } = useParams<{ ref: string; directorId: string }>();
  const [app, setApp] = useState<TrackedApplication | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getApplication(ref)
      .then(setApp)
      .catch((err) => setLoadError(err instanceof ApiClientError ? err.message : 'Unable to open this link.'));
  }, [ref]);

  const director = app?.directors.find((d) => d.id === directorId);
  const consent = director?.consent;
  const expired = !!consent?.sentAt && Date.now() > new Date(consent.sentAt).getTime() + CONSENT_WINDOW_MS;
  const alreadyDone = consent?.status === 'CONSENTED' || consent?.status === 'MANUAL';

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
          {app && director && (
            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-bg p-3.5 text-14">
              <div>
                <dt className="text-12 text-muted">Company</dt>
                <dd className="font-medium text-ink">{app.companyName}</dd>
              </div>
              <div>
                <dt className="text-12 text-muted">Financing</dt>
                <dd className="font-medium text-ink tabular-nums">{formatRM(app.amount)}</dd>
              </div>
              <div>
                <dt className="text-12 text-muted">Director</dt>
                <dd className="font-medium text-ink">{director.name}</dd>
              </div>
              <div>
                <dt className="text-12 text-muted">MyKad</dt>
                <dd className="font-medium text-ink tabular-nums">{maskNRIC(director.nric)}</dd>
              </div>
            </dl>
          )}
        </section>

        {loadError ? (
          <Notice tone="danger" title="Link not found" text={loadError} />
        ) : !app ? (
          <p className="text-14 text-muted">Loading…</p>
        ) : !director ? (
          <Notice tone="danger" title="Link not valid" text="This consent link does not match a director on the application." />
        ) : alreadyDone ? (
          <Notice tone="success" title="Consent received" text="Thank you. Your consent is recorded. You can close this page." />
        ) : !consent || consent.status === 'PENDING' ? (
          <Notice tone="warning" title="Link not active yet" text="Your RM has not sent your consent request yet." />
        ) : expired ? (
          <Notice tone="danger" title="Link expired" text="Consent links are valid for 5 days. Ask your RM to resend it." />
        ) : (
          <ConsentFlow app={app} directorId={directorId} onDone={setApp} />
        )}
    </LinkShell>
  );
}

function ConsentFlow({
  app,
  directorId,
  onDone,
}: {
  app: TrackedApplication;
  directorId: string;
  onDone: (app: TrackedApplication) => void;
}) {
  const director = app.directors.find((d) => d.id === directorId)!;
  const consent = director.consent!;

  const [phase, setPhase] = useState<Phase>('verify');
  const [mobile, setMobile] = useState('');
  const [refId, setRefId] = useState('');
  const [nric4, setNric4] = useState('');
  const [otpSent, setOtpSent] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [images, setImages] = useState<IdentityImages>({});
  const [ticks, setTicks] = useState({ credit: false, pdpa: false });
  const [attempts, setAttempts] = useState(0);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestOtp = () => {
    if (mobileDigits(mobile) !== mobileDigits(consent.mobile)) return setError('Mobile number does not match the SMS recipient.');
    if (refId.replace(/\D/g, '') !== consent.referenceId) return setError('Reference ID is incorrect.');
    if (nric4 !== last4(director.nric)) return setError('Last 4 digits of MyKad do not match.');
    setError(null);
    setOtpSent(String(100000 + Math.floor(Math.random() * 900000)));
    setPhase('otp');
  };

  useEffect(() => {
    if (phase === 'otp' && otpSent && otp === otpSent) setPhase('consent');
  }, [otp, otpSent, phase]);

  const ai = useAiIdentityChecks(images, director);
  const [faceMatch, setFaceMatch] = useState<number | undefined>();
  const ready = identityComplete(images) && ticks.credit && ticks.pdpa && !ai.running && ai.warnings === 0;

  const giveConsent = async () => {
    setRunning(true);
    setError(null);
    try {
      const score = await runFaceMatch();
      setFaceMatch(score);
      setAttempts((n) => n + 1);
      const updated = await api.submitConsent(app.ref, director.id, {
        referenceId: consent.referenceId || '',
        faceMatchScore: score,
      });
      await syncLead(updated, director.name, images);
      onDone(updated);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to record your consent. Please try again.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="rounded-card border border-line bg-surface p-5 sm:p-6 space-y-4" data-testid="consent-link">
      <ol className="grid grid-cols-3 gap-2 text-12" aria-label="Consent steps">
        {[
          { key: 'verify', icon: KeyRound, label: 'Verify' },
          { key: 'otp', icon: ShieldCheck, label: 'OTP' },
          { key: 'consent', icon: ScanFace, label: 'Consent' },
        ].map(({ key, icon: Icon, label }, idx) => {
          const order = ['verify', 'otp', 'consent'];
          const active = order.indexOf(phase) >= idx;
          return (
            <li
              key={key}
              className={`flex items-center justify-center gap-1.5 rounded-xl p-2 font-medium ${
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
          <p className="text-14 text-muted">
            Enter the details from the SMS sent to {maskMobile(consent.mobile)}.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field id="v-mobile" label="Mobile number">
              <input id="v-mobile" type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} className={inputBaseClass} />
            </Field>
            <Field id="v-ref" label="16-digit reference ID">
              <input
                id="v-ref"
                inputMode="numeric"
                value={refId}
                onChange={(e) => setRefId(e.target.value)}
                className={`${inputBaseClass} tabular-nums`}
              />
            </Field>
            <Field id="v-nric" label="Last 4 digits of MyKad">
              <input
                id="v-nric"
                inputMode="numeric"
                maxLength={4}
                value={nric4}
                onChange={(e) => setNric4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className={`${inputBaseClass} tabular-nums`}
              />
            </Field>
          </div>
          {DEMO_MODE && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-bg p-3 text-12 text-muted">
              <span>
                Demo SMS · Ref <span className="font-medium text-ink tabular-nums">{groupRef(consent.referenceId)}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMobile(consent.mobile || '');
                  setRefId(consent.referenceId || '');
                  setNric4(last4(director.nric));
                }}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Fill from SMS
              </Button>
            </div>
          )}
          <Button onClick={requestOtp} disabled={!mobile || !refId || nric4.length !== 4}>
            Request OTP
          </Button>
        </>
      )}

      {phase === 'otp' && (
        <div className="space-y-2">
          <p className="text-12 text-muted">
            Enter the 6-digit OTP sent to {maskMobile(consent.mobile)}.{' '}
            <span className="font-medium text-primary" data-testid="demo-otp">
              Demo OTP: {otpSent}
            </span>
          </p>
          <OtpInput
            value={otp}
            onChange={setOtp}
            idPrefix="consent-otp"
            error={otp.length === 6 && otp !== otpSent ? 'Incorrect OTP.' : undefined}
          />
        </div>
      )}

      {phase === 'consent' && (
        <>
          <p className="flex items-center gap-2 text-12 text-success">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> OTP verified
          </p>
          <IdentityCapture name={director.name} images={images} onChange={setImages} />
          <AiChecksPanel checks={ai.checks} faceMatch={faceMatch} />
          {ai.warnings > 0 && (
            <p className="text-12 text-warning">Retake the photo flagged above before you continue.</p>
          )}
          <ConsentSummary />
          <ConsentTicks values={ticks} onChange={(v) => setTicks((t) => ({ ...t, ...v }))} idPrefix="link" />
          {attempts >= MAX_FACE_MATCH_ATTEMPTS ? (
            <p className="text-14 text-danger">
              Face match failed twice. Please visit an RHB branch to give consent manually.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button loading={running} disabled={!ready} onClick={giveConsent} data-testid="give-consent">
                <ScanFace className="h-4 w-4" aria-hidden="true" />
                {running ? 'AI face match to MyKad…' : 'Verify & give consent'}
              </Button>
              <span className="text-12 text-muted">
                Face match attempt {attempts + 1} of {MAX_FACE_MATCH_ATTEMPTS}
              </span>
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
  );
}

/**
 * Attach the director's MyKad and selfie to the CRM lead. When this was the last
 * business owner to consent, move the lead on to Document Collection Pending,
 * where the RM sends the document upload link.
 */
async function syncLead(app: TrackedApplication, name: string, images: IdentityImages) {
  const allConsented = app.directors
    .filter((d) => d.consentRequired)
    .every((d) => d.consent?.status === 'CONSENTED' || d.consent?.status === 'MANUAL');
  const base = name.trim().replace(/[^A-Za-z0-9]+/g, '_') || 'Director';
  const label = { front: 'MyKad_Front', back: 'MyKad_Back', selfie: 'Selfie' } as const;
  const docs: CrmDocument[] = (Object.keys(label) as (keyof typeof label)[]).flatMap((k) => {
    const img = images[k];
    if (!img?.dataUrl) return [];
    const ext = img.fileName.match(/\.[A-Za-z0-9]+$/)?.[0] || '.jpg';
    return [{ key: `${base}-${k}`, fileName: `${base}_${label[k]}${ext}`, dataUrl: img.dataUrl }];
  });
  const ctx = applicationCrmContext(app, { ekyc: allConsented ? 'Completed' : 'Pending' }, (sync) => {
    api.saveApplicationCrm(app.ref, sync).catch(() => {});
  });
  await syncCrmLead(allConsented ? CRM_STAGE.PENDING_DOCUMENTS : CRM_STAGE.PENDING_CONSENT, docs, ctx);
}
