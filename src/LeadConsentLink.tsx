import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock,
  Info,
  Lock,
  Mail,
  MessageSquareText,
  Plus,
  ScanFace,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Button } from './components/Button';
import { Field, inputBaseClass } from './components/Field';
import { OtpInput } from './components/OtpInput';
import {
  CREDIT_TEXT,
  IdentityCapture,
  MAX_FACE_MATCH_ATTEMPTS,
  PDPA_TEXT,
  identityComplete,
  maskMobile,
  mobileDigits,
  DEMO_MODE,
  runFaceMatch,
  type IdentityImages,
} from './components/identity';
import { AiChecksPanel, ConsentSummary, useAiIdentityChecks } from './components/aiIdentity';
import { PRIMARY_DIRECTOR, syncToLead, type LeadLink, type LeadSyncResult } from './lib/lead';

/**
 * Business owner consent & eKYC, laid out like the SME Financing customer app:
 *
 *   Login (mobile, reference ID, last 4 of MyKad) -> OTP -> pending consent ->
 *   application details (approve / decline) -> Give Consent:
 *     1 MyKad upload, 2 facial recognition, 3 business owner details,
 *     4 ownership & source of income
 *   -> T&C acknowledgement -> submit.
 *
 * Opened from the CRM with ?leadid=. MyKad and selfie go to the CRM's DMS; the update then
 * carries the owner's details and both file IDs (MyKad -> Lea_ex11_19, selfie -> Lea_ex11_22)
 * and moves the lead on (unless the link says advance=0).
 */

type Phase = 'login' | 'otp' | 'home' | 'details' | 'consent' | 'tnc' | 'declined' | 'done';
type Section = 'mykad' | 'face' | 'owner' | 'ownership';

const MOBILE_RE = /^(\+?60|0)1\d{8,9}$/;
const RATE_PCT = 5.5;
const DESIGNATIONS = ['Managing Director', 'Executive Director', 'Director', 'Non-Executive Director', 'Partner', 'Sole Proprietor'];
const RACES = ['Bumiputera Malay', 'Bumiputera Others', 'Chinese', 'Indian', 'Others'];
const NET_WORTH = ['<= RM 50K', 'RM 50K – 100K', 'RM 100K – 500K', 'RM 500K – 1M', '> RM 1M'];
const FUND_SOURCES = ['Income / Salary', 'Business income / Dividends', 'Savings', 'Investment returns', 'Inheritance', 'Others'];
const DECLINE_REASONS = ['I am not aware of this application', 'Financing amount or tenure is wrong', 'I am not a director of this company', 'Other reason'];
const SECTIONS: { key: Section; label: string }[] = [
  { key: 'mykad', label: 'MyKad Upload' },
  { key: 'face', label: 'Facial Recognition' },
  { key: 'owner', label: 'Business Owner Details' },
  { key: 'ownership', label: 'Ownership & Source of Income' },
];

const rm = (n: number, dp = 0) => `MYR ${n.toLocaleString('en-MY', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const newOtp = () => String(100000 + Math.floor(Math.random() * 900000));

/** Monthly instalment (annuity) at RATE_PCT. */
function instalment(amount: number, months: number) {
  const r = RATE_PCT / 100 / 12;
  return (amount * r) / (1 - Math.pow(1 + r, -months));
}

/** Date of birth and gender from a 12-digit MyKad number (YYMMDD-PB-###G; odd last digit = male). */
function fromMyKad(mykad: string) {
  const d = mykad.replace(/\D/g, '');
  if (d.length !== 12) return { dob: '', gender: '' };
  const yy = Number(d.slice(0, 2));
  const year = yy > new Date().getFullYear() % 100 ? 1900 + yy : 2000 + yy;
  const date = new Date(year, Number(d.slice(2, 4)) - 1, Number(d.slice(4, 6)));
  const dob = Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return { dob, gender: Number(d[11]) % 2 ? 'Male' : 'Female' };
}

const selectClass = `${inputBaseClass} appearance-none pr-9`;
const pctInput = (v: string) => v.replace(/[^\d.]/g, '').slice(0, 5);

export function LeadConsentLink({ link }: { link: LeadLink }) {
  const [phase, setPhase] = useState<Phase>('login');
  const [mobile, setMobile] = useState(link.mobile);
  const [refId, setRefId] = useState(link.refId);
  const [nric4, setNric4] = useState('');
  const [otpSent, setOtpSent] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [section, setSection] = useState<Section>('mykad');
  const [doneSections, setDoneSections] = useState<Section[]>([]);
  const [images, setImages] = useState<IdentityImages>({});
  const [owner, setOwner] = useState({
    name: '',
    mykad: '',
    designation: DESIGNATIONS.includes(link.role) ? link.role : link.role ? 'Director' : '',
    appointed: link.appointed,
    race: '',
    address1: '',
    address2: '',
    email: link.email,
  });
  const share = link.sharePct !== undefined ? String(link.sharePct) : '';
  const [own, setOwn] = useState({
    ownership: share,
    voting: share,
    netWorth: '',
    sources: [{ source: 'Income / Salary', pct: '100' }],
    overseas: false,
  });
  const [agree, setAgree] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [faceMatch, setFaceMatch] = useState<number | undefined>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LeadSyncResult | null>(null);

  const knownNric = link.mykad.replace(/\D/g, '');
  const knownMobile = link.mobile.trim() ? mobileDigits(link.mobile) : '';
  const name = link.name.trim() || 'Business owner';
  const isPrimary = name.toLowerCase() === PRIMARY_DIRECTOR.name.toLowerCase();
  const amount = link.amount ?? 250000;
  const monthly = instalment(amount, link.tenure);
  const product = link.product || 'SME Online Financing – Term Loan';

  const ai = useAiIdentityChecks(images, {
    name,
    nric: knownNric.length === 12 ? knownNric : nric4,
    address: isPrimary ? PRIMARY_DIRECTOR.address : '',
  });

  // Business owner details come from the MyKad OCR (name, MyKad no., address) as soon as it is read.
  useEffect(() => {
    if (!ai.ocr) return;
    const parts = ai.ocr.address.split(/,\s*/);
    const cut = Math.max(1, Math.ceil(parts.length / 2));
    setOwner((o) => ({
      ...o,
      name: ai.ocr!.name,
      mykad: ai.ocr!.mykad,
      address1: ai.ocr!.address ? parts.slice(0, cut).join(', ') : o.address1,
      address2: ai.ocr!.address ? parts.slice(cut).join(', ') : o.address2,
    }));
  }, [ai.ocr]);

  useEffect(() => {
    if (phase === 'otp' && otpSent && otp === otpSent) setPhase('home');
  }, [otp, otpSent, phase]);

  useEffect(() => {
    window.scrollTo?.({ top: 0 });
    setError(null);
  }, [phase]);

  const { dob, gender } = fromMyKad(owner.mykad || link.mykad);
  const fundTotal = own.sources.reduce((t, s) => t + (Number(s.pct) || 0), 0);
  const pctOk = (v: string) => v !== '' && Number(v) >= 0 && Number(v) <= 100;

  const sectionOk: Record<Section, boolean> = {
    mykad: identityComplete(images, ['front']) && ai.bySlot.front.length > 0 && ai.bySlot.front.every((c) => c.state === 'ok'),
    face: identityComplete(images, ['selfie']) && ai.bySlot.selfie.length > 0 && ai.bySlot.selfie.every((c) => c.state === 'ok'),
    owner:
      owner.name.trim().length >= 3 &&
      owner.mykad.replace(/\D/g, '').length === 12 &&
      !!owner.designation &&
      !!owner.appointed &&
      !!owner.race &&
      owner.address1.trim().length >= 5,
    ownership:
      pctOk(own.ownership) && pctOk(own.voting) && !!own.netWorth && own.sources.every((s) => s.source && pctOk(s.pct)) && fundTotal === 100,
  };

  const login = () => {
    if (!MOBILE_RE.test(mobile.replace(/[\s-]/g, ''))) return setError('Enter a Malaysian mobile number, e.g. 012-345 6789.');
    if (knownMobile && mobileDigits(mobile) !== knownMobile) return setError('This mobile number does not match our record.');
    if (refId.trim().length < 6) return setError('Enter the Reference ID from your SMS.');
    if (refId.trim().toUpperCase() !== link.refId.toUpperCase()) return setError('Reference ID does not match the one in your SMS.');
    if (!/^\d{4}$/.test(nric4)) return setError('Enter the last 4 digits of your MyKad.');
    if (knownNric.length >= 4 && nric4 !== knownNric.slice(-4)) return setError('Last 4 digits of MyKad do not match our record.');
    setError(null);
    setOtp('');
    setOtpSent(newOtp());
    setPhase('otp');
  };

  const next = (s: Section) => {
    if (!sectionOk[s]) return;
    setDoneSections((d) => (d.includes(s) ? d : [...d, s]));
    const i = SECTIONS.findIndex((x) => x.key === s);
    if (i < SECTIONS.length - 1) setSection(SECTIONS[i + 1].key);
    else setPhase('tnc');
  };

  const submit = async () => {
    setRunning(true);
    setError(null);
    try {
      const score = await runFaceMatch();
      setFaceMatch(score);
      setAttempts((n) => n + 1);
      const base = name.replace(/[^A-Za-z0-9]+/g, '_') || 'Owner';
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
          directorName: owner.name.trim(),
          mykadNumber: owner.mykad.trim(),
          address: [owner.address1, owner.address2].map((a) => a.trim()).filter(Boolean).join(', '),
          contactNumber: mobile.trim(),
          secondaryEmail: owner.email.trim(),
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

  const back: Partial<Record<Phase, Phase>> = { otp: 'login', details: 'home', consent: 'details', tnc: 'consent', declined: 'details' };
  const titles: Record<Phase, [string, string?]> = {
    login: ['Login'],
    otp: ['OTP Validation'],
    home: ['Welcome', name],
    details: ['Application Details'],
    consent: ['Give Consent', 'You are required to provide your consent to proceed with the financing application.'],
    tnc: ['Acknowledgement', 'Read the terms and conditions, then submit.'],
    declined: ['Decline Consent'],
    done: ['Consent Submitted'],
  };
  const [title, subtitle] = titles[phase];

  const summaryRows = useMemo(
    () => [
      ['Financing Amount', rm(amount, 2)],
      ['Financing Tenure', `${link.tenure} Months`],
      ['Monthly Instalment', rm(monthly, 2)],
      ['Total Payable', rm(monthly * link.tenure, 2)],
    ],
    [amount, link.tenure, monthly]
  );

  const setSource = (idx: number, patch: Partial<{ source: string; pct: string }>) =>
    setOwn((o) => ({ ...o, sources: o.sources.map((x, j) => (j === idx ? { ...x, ...patch } : x)) }));

  return (
    <div className="min-h-screen bg-bg sm:py-6">
      <div className="mx-auto flex min-h-screen max-w-md flex-col bg-surface sm:min-h-[calc(100vh-3rem)] sm:overflow-hidden sm:rounded-[28px] sm:border sm:border-line sm:shadow-xl">
        <header className="bg-primary px-4 pb-5 pt-3 text-white" data-testid="app-bar">
          <div className="flex h-10 items-center justify-between">
            {back[phase] && !running ? (
              <button
                type="button"
                aria-label="Back"
                onClick={() => setPhase(back[phase]!)}
                className="-ml-2 flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            ) : (
              <span className="w-10" />
            )}
            <span className="rounded-md bg-white px-2 py-1">
              <img src={`${import.meta.env.BASE_URL}rhb-logo.png`} alt="RHB" className="h-5 w-auto" />
            </span>
            <span className="flex w-10 justify-end">
              <Lock className="h-4 w-4 text-white/80" aria-label="Secure link" />
            </span>
          </div>
          <h1 className="mt-3 text-22 font-semibold">{title}</h1>
          {subtitle && <p className="mt-0.5 text-12 text-white/85">{subtitle}</p>}
        </header>

        <main className="flex-1 space-y-4 px-4 py-5">
          {phase === 'login' && (
            <>
              <div>
                <p className="text-16 font-semibold text-ink">Let&apos;s get started</p>
                <p className="text-12 text-muted">
                  {link.app} · {link.company}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-bg p-1 text-14 font-medium" role="tablist">
                <button type="button" role="tab" aria-selected="true" className="rounded-lg bg-surface px-3 py-2 text-primary shadow-sm">
                  Give Consent
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected="false"
                  className="rounded-lg px-3 py-2 text-muted"
                  onClick={() =>
                    setError('Applicants log in to the SME Financing app with their email and password, then open View Summary to give consent.')
                  }
                >
                  Log in as Applicant
                </button>
              </div>
              <Field id="l-mobile" label="Mobile Number" hint={knownMobile ? 'Pre-filled from your application.' : undefined}>
                <input
                  id="l-mobile"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  className={`${inputBaseClass} tabular-nums`}
                  placeholder="012-345 6789"
                  inputMode="tel"
                  autoComplete="tel"
                />
              </Field>
              <Field id="l-ref" label="Reference ID" hint="As per SMS">
                <input id="l-ref" value={refId} onChange={(e) => setRefId(e.target.value.toUpperCase())} className={`${inputBaseClass} tabular-nums`} autoComplete="off" />
              </Field>
              <Field id="l-nric" label="Last 4 Digits of MyKad">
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
              <Button fullWidth size="lg" onClick={login} disabled={nric4.length !== 4 || !mobile.trim() || !refId.trim()} data-testid="login">
                LOGIN
              </Button>
              {DEMO_MODE && knownNric && nric4 !== knownNric.slice(-4) && (
                <Button variant="secondary" size="sm" fullWidth onClick={() => setNric4(knownNric.slice(-4))}>
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Fill demo details
                </Button>
              )}
            </>
          )}

          {phase === 'otp' && (
            <div className="space-y-4 text-center">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary-soft text-primary">
                <MessageSquareText className="h-7 w-7" aria-hidden="true" />
              </span>
              <p className="text-14 text-ink">
                Enter the 6-digit OTP sent to <span className="font-semibold tabular-nums">{maskMobile(mobile)}</span>
              </p>
              <div className="flex justify-center">
                <OtpInput value={otp} onChange={setOtp} idPrefix="lead-otp" error={otp.length === 6 && otp !== otpSent ? 'Incorrect OTP.' : undefined} />
              </div>
              <p className="text-12 text-muted">
                <span className="font-medium text-primary" data-testid="demo-otp">
                  Demo OTP: {otpSent}
                </span>
                {' · '}
                <button
                  type="button"
                  className="font-medium text-primary underline-offset-2 hover:underline"
                  onClick={() => {
                    setOtp('');
                    setOtpSent(newOtp());
                  }}
                >
                  Resend OTP
                </button>
              </p>
            </div>
          )}

          {phase === 'home' && (
            <>
              <p className="flex items-center gap-2 text-12 text-success">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Logged in securely
              </p>
              <div className="overflow-hidden rounded-card border border-line" data-testid="pending-card">
                <div className="flex items-center gap-1.5 bg-warning-soft px-3.5 py-2 text-12 font-semibold text-warning">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Pending Consent
                </div>
                <div className="space-y-3 p-3.5">
                  <ProductBlock product={product} type={link.productType} refId={link.refId} />
                  <Rows rows={summaryRows} />
                  <Button variant="outline" fullWidth onClick={() => setPhase('details')} data-testid="view-details">
                    VIEW DETAILS
                  </Button>
                </div>
              </div>
            </>
          )}

          {phase === 'details' && (
            <>
              <Card>
                <ProductBlock product={product} type={link.productType} refId={link.refId} />
              </Card>
              <Card>
                <p className="text-12 text-muted">Company Details</p>
                <p className="flex items-center gap-1.5 text-14 font-semibold text-ink">
                  <Building2 className="h-4 w-4 text-primary" aria-hidden="true" /> {link.company}
                </p>
                {link.ssm && <p className="text-12 text-muted tabular-nums">Business Registration No: {link.ssm}</p>}
              </Card>
              <Card>
                <Rows rows={summaryRows} />
                <p className="pt-2 text-12 text-muted">Indicative at {RATE_PCT}% p.a. Final terms are in your Letter of Offer.</p>
              </Card>
              <div className="space-y-2.5 pt-1">
                <Button fullWidth size="lg" onClick={() => setPhase('consent')} data-testid="approve-consent">
                  APPROVE CONSENT
                </Button>
                <Button fullWidth variant="outline" className="!border-danger/40 !text-danger" onClick={() => setPhase('declined')} data-testid="decline-consent">
                  DECLINE CONSENT
                </Button>
              </div>
            </>
          )}

          {phase === 'declined' && (
            <>
              <div className="flex items-start gap-3 rounded-card border border-danger/30 bg-danger-soft p-4">
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
                <div className="text-14 text-ink">
                  <p className="font-semibold">You chose not to give consent</p>
                  <p className="text-12 text-muted">Without your consent the bank cannot process this application. Tell us why, then contact your Relationship Manager.</p>
                </div>
              </div>
              <Field id="decline-reason" label="Reason">
                <select id="decline-reason" value={declineReason} onChange={(e) => setDeclineReason(e.target.value)} className={selectClass}>
                  <option value="">Select a reason</option>
                  {DECLINE_REASONS.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </Field>
              {declineReason && <p className="text-12 text-success">Noted. You can close this page, or go back if you change your mind.</p>}
              <Button variant="secondary" fullWidth onClick={() => setPhase('details')}>
                Back to application
              </Button>
            </>
          )}

          {phase === 'consent' && (
            <div className="space-y-3" data-testid="give-consent-steps">
              {SECTIONS.map(({ key: s, label }, i) => {
                const isOpen = section === s;
                const isDone = doneSections.includes(s);
                const reachable = isDone || i === 0 || doneSections.includes(SECTIONS[i - 1].key);
                return (
                  <section key={s} className={`overflow-hidden rounded-card border ${isOpen ? 'border-primary/40' : 'border-line'}`}>
                    <button
                      type="button"
                      disabled={!reachable}
                      onClick={() => setSection(s)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left disabled:cursor-not-allowed"
                    >
                      <span className={`flex items-center gap-2 text-14 font-semibold ${isDone ? 'text-success' : reachable ? 'text-ink' : 'text-muted/70'}`}>
                        Step {i + 1} - {label}
                        {isDone && <CheckCircle2 className="h-4 w-4" aria-label="done" />}
                      </span>
                      <ChevronDown className={`h-4 w-4 text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    {isOpen && (
                      <div className="space-y-4 border-t border-line px-4 pb-4 pt-3.5">
                        {s === 'mykad' && (
                          <>
                            <p className="text-12 text-muted">Tap to capture the front of your MyKad. Your details are read from it.</p>
                            <IdentityCapture name={name} images={images} onChange={setImages} only={['front']} />
                            <AiChecksPanel checks={ai.bySlot.front} />
                          </>
                        )}
                        {s === 'face' && (
                          <>
                            <p className="text-12 text-muted">Tap to perform facial recognition. Look at the camera, blink and smile.</p>
                            <IdentityCapture name={name} images={images} onChange={setImages} only={['selfie']} />
                            <AiChecksPanel checks={ai.bySlot.selfie} />
                          </>
                        )}
                        {s === 'owner' && (
                          <>
                            <p className="flex items-center gap-1 text-12 text-muted">
                              <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" /> Name, MyKad and address read from your MyKad. Appointment date from CTOS.
                            </p>
                            <Field id="o-name" label="Name as per MyKad" required>
                              <input id="o-name" value={owner.name} onChange={(e) => setOwner((o) => ({ ...o, name: e.target.value }))} className={inputBaseClass} />
                            </Field>
                            <Field id="o-mykad" label="MyKad Number" required>
                              <input
                                id="o-mykad"
                                value={owner.mykad}
                                onChange={(e) => setOwner((o) => ({ ...o, mykad: e.target.value.replace(/[^\d-]/g, '').slice(0, 14) }))}
                                className={`${inputBaseClass} tabular-nums`}
                                inputMode="numeric"
                              />
                            </Field>
                            <div className="grid grid-cols-2 gap-3">
                              <Field id="o-dob" label="Date of Birth">
                                <input id="o-dob" value={dob} disabled className={inputBaseClass} />
                              </Field>
                              <Field id="o-gender" label="Gender">
                                <input id="o-gender" value={gender} disabled className={inputBaseClass} />
                              </Field>
                            </div>
                            <Field id="o-designation" label="Designation" required>
                              <Select id="o-designation" value={owner.designation} onChange={(v) => setOwner((o) => ({ ...o, designation: v }))} options={DESIGNATIONS} placeholder="Select designation" />
                            </Field>
                            <Field id="o-appointed" label="Date of Appointment" hint={link.appointed ? 'From CTOS' : undefined} required>
                              <input id="o-appointed" type="date" value={owner.appointed} onChange={(e) => setOwner((o) => ({ ...o, appointed: e.target.value }))} className={inputBaseClass} />
                            </Field>
                            <Field id="o-race" label="Race" required>
                              <Select id="o-race" value={owner.race} onChange={(v) => setOwner((o) => ({ ...o, race: v }))} options={RACES} placeholder="Select race" />
                            </Field>
                            <p className="pt-1 text-14 font-semibold text-ink">Residential Address</p>
                            <Field id="o-addr1" label="Address Line 1" required>
                              <input id="o-addr1" value={owner.address1} onChange={(e) => setOwner((o) => ({ ...o, address1: e.target.value }))} className={inputBaseClass} />
                            </Field>
                            <Field id="o-addr2" label="Address Line 2">
                              <input id="o-addr2" value={owner.address2} onChange={(e) => setOwner((o) => ({ ...o, address2: e.target.value }))} className={inputBaseClass} />
                            </Field>
                            <Field id="o-mobile" label="Contact Number">
                              <input id="o-mobile" value={mobile} disabled className={`${inputBaseClass} tabular-nums`} />
                            </Field>
                            <Field id="o-email" label="Email">
                              <input
                                id="o-email"
                                type="email"
                                value={owner.email}
                                onChange={(e) => setOwner((o) => ({ ...o, email: e.target.value }))}
                                className={inputBaseClass}
                                placeholder="name@company.com"
                              />
                            </Field>
                          </>
                        )}
                        {s === 'ownership' && (
                          <>
                            <div className="flex items-start gap-2 rounded-xl bg-primary-soft/60 p-3 text-12 text-ink">
                              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                              These fields identify key persons and sum up shareholding % and voting rights.
                            </div>
                            <p className="text-14 font-semibold text-ink">Ownership</p>
                            <div className="grid grid-cols-2 gap-3">
                              <Field id="w-own" label="Ownership (%)" required>
                                <input id="w-own" value={own.ownership} onChange={(e) => setOwn((o) => ({ ...o, ownership: pctInput(e.target.value) }))} className={`${inputBaseClass} tabular-nums`} inputMode="decimal" />
                              </Field>
                              <Field id="w-vote" label="Voting (%)" required>
                                <input id="w-vote" value={own.voting} onChange={(e) => setOwn((o) => ({ ...o, voting: pctInput(e.target.value) }))} className={`${inputBaseClass} tabular-nums`} inputMode="decimal" />
                              </Field>
                            </div>
                            <Field id="w-worth" label="Net Worth in MYR" required>
                              <Select id="w-worth" value={own.netWorth} onChange={(v) => setOwn((o) => ({ ...o, netWorth: v }))} options={NET_WORTH} placeholder="Select net worth" />
                            </Field>
                            <div>
                              <p className="text-14 font-semibold text-ink">Source of Fund</p>
                              <p className="text-12 text-muted">In Malaysia</p>
                            </div>
                            {own.sources.map((src, idx) => (
                              <div key={idx} className="space-y-3 rounded-xl border border-line p-3">
                                <div className="flex items-center justify-between">
                                  <p className="text-12 font-semibold text-muted">Source {idx + 1}</p>
                                  {idx > 0 && (
                                    <button
                                      type="button"
                                      aria-label={`Remove source ${idx + 1}`}
                                      className="text-muted hover:text-danger"
                                      onClick={() => setOwn((o) => ({ ...o, sources: o.sources.filter((_, j) => j !== idx) }))}
                                    >
                                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                                <Field id={`w-src-${idx}`} label="Source of Income">
                                  <Select id={`w-src-${idx}`} value={src.source} onChange={(v) => setSource(idx, { source: v })} options={FUND_SOURCES} placeholder="Select source" />
                                </Field>
                                <Field id={`w-pct-${idx}`} label="Allocation of Fund (%)">
                                  <input id={`w-pct-${idx}`} value={src.pct} onChange={(e) => setSource(idx, { pct: pctInput(e.target.value) })} className={`${inputBaseClass} tabular-nums`} inputMode="decimal" />
                                </Field>
                              </div>
                            ))}
                            {fundTotal !== 100 && <p className="text-12 text-warning">Allocation of fund must add up to 100% (now {fundTotal}%).</p>}
                            {own.sources.length < 3 && (
                              <button
                                type="button"
                                className="flex w-full items-center justify-center gap-1.5 text-14 font-semibold text-primary"
                                onClick={() => setOwn((o) => ({ ...o, sources: [...o.sources, { source: '', pct: '' }] }))}
                              >
                                <Plus className="h-4 w-4" aria-hidden="true" /> ADD SOURCE OF FUND
                              </button>
                            )}
                            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line p-3 text-14 text-ink">
                              My company has business relationships and transactions overseas
                              <input
                                type="checkbox"
                                role="switch"
                                checked={own.overseas}
                                onChange={(e) => setOwn((o) => ({ ...o, overseas: e.target.checked }))}
                                className="peer sr-only"
                              />
                              <span
                                className="relative h-6 w-11 shrink-0 rounded-full bg-line transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-5"
                                aria-hidden="true"
                              />
                            </label>
                          </>
                        )}
                        <div className="flex justify-end">
                          <Button onClick={() => next(s)} disabled={!sectionOk[s] || ai.running} data-testid={`next-${s}`}>
                            NEXT
                          </Button>
                        </div>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}

          {phase === 'tnc' && (
            <>
              <div className="max-h-[42vh] space-y-3 overflow-y-auto rounded-card border border-line p-4 text-12 text-ink" data-testid="tnc">
                <p className="text-center text-14 font-semibold">Terms and Conditions</p>
                <ol className="list-decimal space-y-2 pl-4 text-muted">
                  <li>{CREDIT_TEXT}</li>
                  <li>{PDPA_TEXT}</li>
                  <li>I confirm that I am a director / shareholder of {link.company} and that the details I have given are true and complete.</li>
                  <li>I am not an undischarged bankrupt and no legal proceedings are pending against me that would affect this financing.</li>
                  <li>I agree that the bank may verify my identity with my MyKad and selfie, and keep them with this application.</li>
                  <li>I understand the bank may decline the application, or change the amount offered, after its assessment.</li>
                </ol>
              </div>
              <ConsentSummary />
              <label htmlFor="tnc-agree" className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-bg/40 p-3">
                <input
                  id="tnc-agree"
                  type="checkbox"
                  checked={agree}
                  onChange={(e) => setAgree(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-line text-primary focus:ring-primary"
                />
                <span className="text-12 text-ink">
                  I, <span className="font-semibold">{owner.name || name}</span> (MyKad {owner.mykad || '—'}), have read and agree to the terms above and consent to {link.company} applying for this financing.
                </span>
              </label>
              <AiChecksPanel checks={[]} faceMatch={faceMatch} />
              {attempts >= MAX_FACE_MATCH_ATTEMPTS ? (
                <p className="text-14 text-danger">Face match failed twice. Please visit an RHB branch to give consent manually.</p>
              ) : (
                <Button fullWidth size="lg" loading={running} disabled={!agree} onClick={submit} data-testid="give-consent">
                  <ScanFace className="h-4 w-4" aria-hidden="true" />
                  {running ? 'Face match & sending to the bank…' : 'SUBMIT'}
                </Button>
              )}
            </>
          )}

          {phase === 'done' && result && (
            <div className="space-y-4 text-center" data-testid="consent-done">
              {result.failed.length || result.statusError ? (
                <AlertTriangle className="mx-auto h-14 w-14 text-warning" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mx-auto h-14 w-14 text-success" aria-hidden="true" />
              )}
              <div>
                <p className="text-16 font-semibold text-ink">Thank you, {owner.name || name}</p>
                <p className="text-14 text-muted">
                  {result.failed.length || result.statusError
                    ? `Your consent is recorded. ${result.failed.length ? `${result.failed.length} file(s) could not reach the bank yet. ` : ''}${result.statusError ? 'Your RM will complete the update.' : ''}`
                    : `Your consent and eKYC are complete${result.statusName ? ` and your application is now at "${result.statusName}"` : ''}.`}
                </p>
                {result.notLinked && (
                  <p className="mt-2 rounded-lg bg-warning-soft px-3 py-2 text-12 text-warning" data-testid="not-linked">
                    This link has no CRM lead ID, so nothing was sent to the bank.
                  </p>
                )}
              </div>
              <div className="text-left">
                <AiChecksPanel checks={ai.checks} faceMatch={faceMatch} />
              </div>
              <div className="flex items-start gap-2 rounded-xl bg-primary-soft/60 p-3 text-left text-12 text-ink">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                An email will be sent for document upload once all directors have provided consent.
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="text-12 font-medium text-danger">
              {error}
            </p>
          )}
        </main>

        <footer className="flex items-center justify-center gap-1.5 px-4 pb-5 text-12 text-muted">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Link valid for 5 days from the SMS
        </footer>
      </div>
    </div>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <div className="space-y-0.5 rounded-card border border-line p-3.5">{children}</div>;
}

function ProductBlock({ product, type, refId }: { product: string; type: string; refId: string }) {
  return (
    <div>
      <p className="text-12 text-muted">Product Name</p>
      <p className="text-16 font-semibold text-ink">{product}</p>
      <p className="text-12 text-muted">Product Type: {type}</p>
      <p className="text-12 text-muted tabular-nums">Reference ID: {refId}</p>
    </div>
  );
}

function Rows({ rows }: { rows: string[][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-12 text-muted">{k}</dt>
          <dd className="text-14 font-semibold text-ink tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Select({ id, value, onChange, options, placeholder }: { id: string; value: string; onChange: (v: string) => void; options: string[]; placeholder: string }) {
  return (
    <div className="relative">
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
    </div>
  );
}
