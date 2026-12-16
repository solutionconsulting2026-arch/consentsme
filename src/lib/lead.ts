/**
 * Link opened from the CRM with a lead ID, the same way as the site visit:
 *
 *   https://<host>/?leadid=8990
 *
 * Optional parameters pre-fill the screen: name, mykad, mobile, email, company,
 * amount, app (application name) and product. Without a name the link is for the
 * primary contact director of the demo company (Siti Binti Kassim), pre-filled.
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
  email: string;
  company: string;
  /** Application name shown in the header, e.g. "SME Online Financing". */
  app: string;
  product: string;
  /** Director's role in the company, e.g. "Managing Director". */
  role: string;
  amount?: number;
  /** Tenure in months. */
  tenure: number;
  /** Conventional or Islamic. */
  productType: string;
  /** Reference ID the customer received by SMS. */
  refId: string;
  /** Company SSM registration number. */
  ssm: string;
  /** Owner's shareholding %, pre-fills ownership and voting allocation. */
  sharePct?: number;
  /** Date of appointment as director (YYYY-MM-DD), from CTOS. */
  appointed: string;
  advance: boolean;
}

/**
 * Primary contact director of the demo company (fictional data, same as the main app's
 * CTOS fixture). Used when the CRM link carries no name.
 */
export const PRIMARY_DIRECTOR = {
  name: 'Siti Binti Kassim',
  mykad: '850312-10-5482',
  mobile: '012-345 6782',
  email: 'siti.kassim@majujaya.com.my',
  role: 'Managing Director',
  company: 'MAJU JAYA ENGINEERING SDN. BHD',
  /** Home address as printed on the (fictional) MyKad. */
  address: 'No. 8, Jalan Setia 3/2, Taman Setia, 47400 Petaling Jaya, Selangor',
  ssm: '201901031904',
  sharePct: 60,
  appointed: '2019-03-14',
};

/**
 * Reads ?leadid= and the optional pre-fill values. Without a (numeric) lead ID the
 * link still opens and works end to end; leadId is then '' and nothing is sent to the CRM.
 */
export function readLeadLink(search = window.location.search, hash = window.location.hash): LeadLink {
  // Some CRM email editors turn '&' into ';' around merge fields (?leadid=8411;ref=...), so ';' also separates.
  const params = new URLSearchParams(search.replace(/;/g, '&'));
  const hashParams = new URLSearchParams(hash.replace(/^#/, '').replace(/;/g, '&'));
  const get = (re: RegExp) => {
    let value = '';
    for (const source of [params, hashParams]) for (const [k, v] of source) if (re.test(k) && v.trim()) value = v.trim();
    return value;
  };
  // Leading digits only, so a lead ID with junk after it (8411;ref=..., 8411%20) still links.
  const leadId = get(/^(lea?d?_?id|lead)$/i).match(/^\d+/)?.[0] ?? '';
  const amount = Number(get(/^amount$/i).replace(/[^\d.]/g, ''));
  const tenure = Number(get(/^tenure$/i).replace(/\D/g, ''));
  const share = Number(get(/^(share|sharepct|ownership)$/i).replace(/[^\d.]/g, ''));
  const name = get(/^name$/i).slice(0, 80);
  // No name in the link: the consent is for the primary contact director, fully pre-filled.
  const primary = !name || name.toLowerCase() === PRIMARY_DIRECTOR.name.toLowerCase();
  const pick = (re: RegExp, max: number, fallback: string) => get(re).slice(0, max) || (primary ? fallback : '');
  return {
    leadId: /^\d+$/.test(leadId) ? leadId : '',
    name: name || PRIMARY_DIRECTOR.name,
    mykad: pick(/^(mykad|nric|ic)$/i, 14, PRIMARY_DIRECTOR.mykad),
    mobile: pick(/^(mobile|phone)$/i, 16, PRIMARY_DIRECTOR.mobile),
    email: pick(/^e-?mail$/i, 120, PRIMARY_DIRECTOR.email),
    company: get(/^company$/i).slice(0, 120) || PRIMARY_DIRECTOR.company,
    app: get(/^(app|application|appname)$/i).slice(0, 80) || 'SME Online Financing',
    product: get(/^(product|facility)$/i).slice(0, 80),
    role: pick(/^role$/i, 40, PRIMARY_DIRECTOR.role),
    amount: Number.isFinite(amount) && amount > 0 ? amount : undefined,
    tenure: tenure >= 6 && tenure <= 120 ? tenure : 60,
    productType: /islam/i.test(get(/^(type|concept|producttype)$/i)) ? 'Islamic' : 'Conventional',
    refId:
      get(/^(ref|refid|reference)$/i).slice(0, 24) ||
      (leadId ? `SME${leadId}` : 'SME0000'),
    ssm: get(/^(ssm|regno)$/i).slice(0, 20) || (primary ? PRIMARY_DIRECTOR.ssm : ''),
    sharePct: share > 0 && share <= 100 ? share : primary ? PRIMARY_DIRECTOR.sharePct : undefined,
    appointed: get(/^appointed$/i).slice(0, 10) || (primary ? PRIMARY_DIRECTOR.appointed : ''),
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
  /** Update field that receives this file's DMS file ID, e.g. mykadFileId (Lea_ex11_19). */
  field?: string;
}

export interface LeadSyncResult {
  uploaded: string[];
  /** DMS file IDs returned by the upload, by field (e.g. { mykadFileId: 3165 }). */
  fileIds: Record<string, number | string>;
  failed: { fileName: string; message: string }[];
  statusName?: string;
  statusError?: string;
  /** True when the link had no lead ID, so nothing was sent to the CRM. */
  notLinked?: boolean;
}

/**
 * Attaches the files to the CRM lead, then (unless advance is off) updates the lead with the
 * fields plus each file's DMS file ID in its field, which maps the document to that field and
 * moves the lead to its next status.
 */
export async function syncToLead(
  leadId: string,
  files: LeadFile[],
  opts: { advance: boolean; fields?: Record<string, unknown> }
): Promise<LeadSyncResult> {
  if (!leadId) return { uploaded: files.map((f) => f.fileName), fileIds: {}, failed: [], notLinked: true };
  const out: LeadSyncResult = { uploaded: [], fileIds: {}, failed: [] };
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
      if (f.field && data.fileId !== undefined && data.fileId !== null && data.fileId !== '') out.fileIds[f.field] = data.fileId;
    } catch (err) {
      out.failed.push({ fileName: f.fileName, message: err instanceof Error ? err.message : String(err) });
    }
  }
  if (opts.advance) {
    try {
      const res = await fetch(`${CRM_BASE}/api/crm/lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update', leadId, fields: { ...(opts.fields || {}), ...out.fileIds } }),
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
