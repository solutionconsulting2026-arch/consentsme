/**
 * Link opened from the CRM with a lead ID, the same way as the site visit:
 *
 *   https://<host>/?leadid=8990
 *
 * Optional parameters pre-fill the screen: name, mykad, mobile, company, amount.
 * advance=0 attaches files to the lead without moving its status (for example
 * when several business owners each get a consent link and only the last one
 * should move the lead on).
 *
 * CRM calls go to the main SME Financing app's /api/crm proxy, which holds the
 * CRM credentials and accepts calls from this app's domain only.
 */

const MAIN_APP = 'https://digital-sme-financing.vercel.app';

/** Same domain as the main app (or local dev): relative /api/crm. Otherwise the main app's proxy. */
export const CRM_BASE = (() => {
  const configured = import.meta.env.VITE_CRM_BASE as string | undefined;
  if (configured !== undefined) return configured.replace(/\/+$/, '');
  if (typeof window === 'undefined') return '';
  const host = window.location.hostname;
  return host === 'digital-sme-financing.vercel.app' || host === 'localhost' || host === '127.0.0.1' ? '' : MAIN_APP;
})();

export interface LeadLink {
  leadId: string;
  name: string;
  mykad: string;
  mobile: string;
  company: string;
  amount?: number;
  advance: boolean;
}

/**
 * Reads ?leadid= and the optional pre-fill values. Without a (numeric) lead ID the
 * link still opens and works end to end; leadId is then '' and nothing is sent to the CRM.
 */
export function readLeadLink(search = window.location.search, hash = window.location.hash): LeadLink {
  const params = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  const get = (re: RegExp) => {
    let value = '';
    for (const source of [params, hashParams]) for (const [k, v] of source) if (re.test(k) && v.trim()) value = v.trim();
    return value;
  };
  const leadId = get(/^(lea?d?_?id|lead)$/i);
  const amount = Number(get(/^amount$/i).replace(/[^\d.]/g, ''));
  return {
    leadId: /^\d+$/.test(leadId) ? leadId : '',
    name: get(/^name$/i).slice(0, 80),
    mykad: get(/^(mykad|nric|ic)$/i).slice(0, 14),
    mobile: get(/^(mobile|phone)$/i).slice(0, 16),
    company: get(/^company$/i).slice(0, 120),
    amount: Number.isFinite(amount) && amount > 0 ? amount : undefined,
    advance: get(/^advance$/i) !== '0',
  };
}

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_DIM = 1600;

async function toUploadBlob(file: Blob, fileName: string): Promise<{ blob: Blob; fileName: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return { blob: file, fileName };
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob ? { blob, fileName: fileName.replace(/\.[^.]+$/, '') + '.jpg' } : { blob: file, fileName };
  } catch {
    return { blob: file, fileName };
  }
}

export interface LeadFile {
  fileName: string;
  blob?: Blob;
  dataUrl?: string;
}

export interface LeadSyncResult {
  uploaded: string[];
  failed: { fileName: string; message: string }[];
  statusName?: string;
  statusError?: string;
  /** True when the link had no lead ID, so nothing was sent to the CRM. */
  notLinked?: boolean;
}

/** Attaches the files to the CRM lead, then (unless advance is off) moves the lead to its next status. */
export async function syncToLead(
  leadId: string,
  files: LeadFile[],
  opts: { advance: boolean; fields?: Record<string, unknown> }
): Promise<LeadSyncResult> {
  if (!leadId) return { uploaded: files.map((f) => f.fileName), failed: [], notLinked: true };
  const out: LeadSyncResult = { uploaded: [], failed: [] };
  for (const f of files) {
    try {
      const source = f.blob ?? (await (await fetch(f.dataUrl!)).blob());
      const { blob, fileName } = await toUploadBlob(source, f.fileName);
      if (blob.size > MAX_UPLOAD_BYTES) throw new Error(`${fileName} is larger than 4 MB`);
      const fd = new FormData();
      fd.append('leadId', leadId);
      fd.append('file', blob, fileName);
      const res = await fetch(`${CRM_BASE}/api/crm/document`, { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || `Upload failed (HTTP ${res.status})`);
      out.uploaded.push(fileName);
    } catch (err) {
      out.failed.push({ fileName: f.fileName, message: err instanceof Error ? err.message : String(err) });
    }
  }
  if (opts.advance) {
    try {
      const res = await fetch(`${CRM_BASE}/api/crm/lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update', leadId, fields: opts.fields || {} }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || `Status update failed (HTTP ${res.status})`);
      const code = data.result?.StatusCode;
      out.statusName = Array.isArray(code) && typeof code[1] === 'string' ? code[1] : undefined;
    } catch (err) {
      out.statusError = err instanceof Error ? err.message : String(err);
    }
  }
  return out;
}
