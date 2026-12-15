import type { CrmLeadSync, TrackedApplication } from '../types';

/**
 * Application data for the link.
 *
 * - VITE_API_BASE set: the CRM / back-end API (endpoints in API_CONTRACT.md of the
 *   main SME Financing repo).
 * - VITE_API_BASE empty (demo): the main app's demo records. This app is served under
 *   the main domain (/consent, /documents), so it shares that domain's browser storage.
 */
const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '');
const DB_KEY = 'rhb-sme-mock-db-v1';
const DEMO_OTP = '123456';

export class DataError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: init?.body instanceof FormData ? init?.headers : { 'Content-Type': 'application/json', ...init?.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new DataError(data.code || 'ERROR', data.message || 'Something went wrong. Please try again.');
  return data as T;
}

// ---- Demo store (shared with the main app on the same domain) ----

type Db = { applications: Record<string, TrackedApplication> } & Record<string, unknown>;

function readDb(): Db {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) return JSON.parse(raw) as Db;
  } catch {
    // ignore
  }
  return { applications: {} };
}

function update<T>(ref: string, fn: (app: TrackedApplication) => T): T {
  const db = readDb();
  const app = db.applications?.[ref.toUpperCase()];
  if (!app) throw new DataError('APPLICATION_NOT_FOUND', `We couldn't find application ${ref}.`);
  const out = fn(app);
  localStorage.setItem(DB_KEY, JSON.stringify(db));
  return out;
}

const pause = (ms = 500) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const consentDone = (d: TrackedApplication['directors'][number]) =>
  d.consent?.status === 'CONSENTED' || d.consent?.status === 'MANUAL';

export const data = {
  async getApplication(ref: string): Promise<TrackedApplication> {
    if (API_BASE) return http(`/applications/${encodeURIComponent(ref)}`);
    await pause(200);
    return update(ref, (app) => structuredClone(app));
  },

  async saveApplicationCrm(ref: string, crm: CrmLeadSync) {
    if (API_BASE) return http(`/applications/${encodeURIComponent(ref)}/crm`, { method: 'POST', body: JSON.stringify(crm) });
    update(ref, (app) => {
      app.crm = crm;
    });
  },

  async submitConsent(
    ref: string,
    directorId: string,
    payload: { referenceId: string; faceMatchScore: number }
  ): Promise<TrackedApplication> {
    if (API_BASE)
      return http(`/applications/${encodeURIComponent(ref)}/consent/${encodeURIComponent(directorId)}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    await pause();
    return update(ref, (app) => {
      const d = app.directors.find((x) => x.id === directorId);
      if (!d) throw new DataError('DIRECTOR_NOT_FOUND', 'Director not found on this application.');
      if (!d.consent || d.consent.status === 'PENDING')
        throw new DataError('LINK_NOT_SENT', 'No consent link has been sent to this director yet.');
      if (!consentDone(d)) {
        if (payload.referenceId !== d.consent.referenceId)
          throw new DataError('REFERENCE_MISMATCH', 'The reference ID does not match this consent link.');
        d.consent = { ...d.consent, status: 'CONSENTED', method: 'SMS_LINK', consentedAt: now(), faceMatchScore: payload.faceMatchScore };
        d.kycStatus = 'VERIFIED';
        app.activity.unshift({ at: now(), text: `${d.name} verified their identity and gave consent for credit checks.` });
        if (app.directors.filter((x) => x.consentRequired).every(consentDone)) {
          app.tasks.filter((t) => t.type === 'DIRECTOR_CONSENT' && t.status === 'OPEN').forEach((t) => (t.status = 'DONE'));
          app.activity.unshift({
            at: now(),
            text: 'All business owners have consented. Your RM will now send you a link to upload documents.',
          });
        }
      }
      return structuredClone(app);
    });
  },

  async uploadDocument(
    ref: string,
    p: { file: File; taskId: string; bank?: string; fromMonth?: string; toMonth?: string }
  ) {
    if (API_BASE) {
      const fd = new FormData();
      fd.append('file', p.file);
      fd.append('taskId', p.taskId);
      if (p.bank) fd.append('bank', p.bank);
      if (p.fromMonth) fd.append('fromMonth', p.fromMonth);
      if (p.toMonth) fd.append('toMonth', p.toMonth);
      return http<{ docId: string }>(`/applications/${encodeURIComponent(ref)}/documents`, { method: 'POST', body: fd });
    }
    await pause(200);
    return update(ref, (app) => {
      const docId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      app.documents.push({
        docId,
        fileName: p.file.name,
        sizeBytes: p.file.size,
        bank: p.bank,
        fromMonth: p.fromMonth,
        toMonth: p.toMonth,
        taskId: p.taskId,
        uploadedAt: now(),
      });
      return { docId };
    });
  },

  async submitDocuments(
    ref: string,
    payload: { taskId: string; einvoice: { registered?: 'YES' | 'NO'; tin?: string } }
  ): Promise<TrackedApplication> {
    if (API_BASE)
      return http(`/applications/${encodeURIComponent(ref)}/documents/submit`, { method: 'POST', body: JSON.stringify(payload) });
    await pause();
    return update(ref, (app) => {
      const task = app.tasks.find((t) => t.id === payload.taskId && t.type === 'DOCUMENT_UPLOAD');
      if (!task) throw new DataError('LINK_NOT_SENT', 'No document request is open for this application.');
      if (task.status === 'OPEN') {
        task.status = 'DONE';
        app.einvoice = payload.einvoice;
        app.stage = 'APPLICATION_RECEIVED';
        const count = app.documents.filter((d) => d.taskId === task.id).length;
        app.activity.unshift({ at: now(), text: `You uploaded ${count} document(s). Your application is now with credit assessment.` });
      }
      return structuredClone(app);
    });
  },

  async sendOtp(mobile: string): Promise<{ requestId: string }> {
    if (API_BASE) return http('/otp/send', { method: 'POST', body: JSON.stringify({ mobile }) });
    await pause(300);
    return { requestId: `otp-${Date.now()}` };
  },

  async verifyOtp(requestId: string, otp: string): Promise<{ verified: boolean }> {
    if (API_BASE) return http('/otp/verify', { method: 'POST', body: JSON.stringify({ requestId, otp }) });
    await pause(300);
    if (otp !== DEMO_OTP) throw new DataError('OTP_INVALID', "That code doesn't match.");
    return { verified: true };
  },
};
