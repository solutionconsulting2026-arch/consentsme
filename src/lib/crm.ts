import type { CrmLeadSync } from '../types';

/**
 * CRMNEXT lead client for the links the RM sends from the CRM (same code as the
 * main SME Financing app). Calls go to the main domain's /api/crm proxy.
 *
 * Moves the CRMNEXT lead through the SME Financing process as the customer
 * completes each step of the digital journey:
 *
 *   1  New Lead                       (Application closed and submitted -> lead created)
 *   2  Pending Consent                (Same call: the RM sends consent links from the CRM)
 *   3  Document Collection Pending    (Every business owner consented through their link)
 *   4  Credit Approval in Progress    (Customer uploaded documents through the document link)
 *
 * The customer journey ends at submission (business, details & financing, declaration).
 * Consent and documents are collected afterwards through links the RM sends from the CRM:
 * /consent/:ref/:directorId for each director, then /documents/:ref for the customer.
 * Business owner consent comes before document upload. The CRM process (ProcessID 10000974) must list its statuses in the
 * same order, because each update call advances the lead one status. The status name
 * the CRM returns is stored as `statusName`, so the app always shows the real status.
 * Syncing to a stage catches up any missed steps in order. Calls are queued so they never overlap.
 * CRM errors are logged and stored on the draft; they never block the customer.
 */
export const CRM_STAGES = [
  'Not created',
  'New Lead',
  'Pending Consent',
  'Document Collection Pending',
  'Credit Approval in Progress',
] as const;

export const CRM_STAGE = {
  NEW_LEAD: 1,
  PENDING_CONSENT: 2,
  PENDING_DOCUMENTS: 3,
  CREDIT_APPROVAL: 4,
} as const;

const CRM_ENDPOINT = import.meta.env.VITE_CRM_ENDPOINT || '/api/crm/lead';
const CRM_DOC_ENDPOINT = import.meta.env.VITE_CRM_DOC_ENDPOINT || '/api/crm/document';

/** A file to attach to the CRM lead (e.g. a director's MyKad photo). */
export interface CrmDocument {
  key: string;
  fileName: string;
  /** Either an in-memory file/blob or a data URL. */
  blob?: Blob;
  dataUrl?: string;
}

/** Vercel functions accept at most 4.5 MB per request. */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

const MAX_IMAGE_DIM = 1600;

/** Images are downscaled to JPEG so each upload stays well under the 4.5 MB function limit. */
async function toUploadBlob(doc: CrmDocument): Promise<{ blob: Blob; fileName: string }> {
  const original = doc.blob ?? (await (await fetch(doc.dataUrl!)).blob());
  if (!original.type.startsWith('image/') || original.type === 'image/svg+xml') {
    return { blob: original, fileName: doc.fileName };
  }
  try {
    const bitmap = await createImageBitmap(original);
    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.82)
    );
    if (!blob) throw new Error('canvas.toBlob returned null');
    return { blob, fileName: doc.fileName.replace(/\.[^.]+$/, '') + '.jpg' };
  } catch (err) {
    console.warn('[crm] image compression failed, sending original:', err);
    return { blob: original, fileName: doc.fileName };
  }
}

async function uploadDocument(leadId: string, doc: CrmDocument) {
  const { blob, fileName } = await toUploadBlob(doc);
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error(`${fileName} is ${(blob.size / 1048576).toFixed(1)} MB; the upload limit is 4 MB`);
  }
  const fd = new FormData();
  fd.append('leadId', leadId);
  fd.append('file', blob, fileName);
  const res = await fetch(CRM_DOC_ENDPOINT, { method: 'POST', body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.message || `Document upload HTTP ${res.status}`);
  return data as { fileId?: number | string };
}

/** The status name in a saveObject result, e.g. Result.StatusCode = [101850, "Pending Consent", 0]. */
function statusNameOf(result: unknown): string | undefined {
  const code = (result as { StatusCode?: unknown } | undefined)?.StatusCode;
  const name = Array.isArray(code) ? code[1] : undefined;
  return typeof name === 'string' && name.trim() ? name.trim() : undefined;
}

/** Status to show for a synced lead: what the CRM returned, else the expected stage name. */
export function crmStatusLabel(sync: CrmLeadSync) {
  return sync.statusName || CRM_STAGES[sync.stage] || '';
}

async function callCrm(
  body: Record<string, unknown>
): Promise<{ leadId: string; result?: unknown }> {
  const res = await fetch(CRM_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.message || `CRM proxy HTTP ${res.status}`);
  }
  if (data.fieldsError) console.warn('[crm] some lead fields were not saved:', data.fieldsError);
  return data;
}

/** Where a sync reads and stores lead state, and the lead data it sends. */
export interface CrmSyncContext {
  get(): CrmLeadSync;
  set(sync: CrmLeadSync): void;
  fields(): Record<string, unknown>;
  lead(): { leadName: string; productId: string };
}

async function runSync(ctx: CrmSyncContext, target: number, documents: CrmDocument[]) {
  let sync = ctx.get();
  const save = (next: CrmLeadSync) => {
    sync = { ...next, updatedAt: new Date().toISOString() };
    ctx.set(sync);
  };

  try {
    if (!sync.leadId) {
      const { leadName, productId } = ctx.lead();
      const { leadId } = await callCrm({
        action: 'create',
        lead: { leadName, lastName: leadName, productId },
        fields: ctx.fields(),
      });
      save({ ...sync, leadId, stage: CRM_STAGE.NEW_LEAD, statusName: 'New Lead', lastError: undefined });
      console.info(`[crm] Lead ${leadId} created at "${CRM_STAGES[sync.stage]}"`);
    }

    const advanceTo = async (stage: number) => {
      while (sync.stage < stage) {
        const { result } = await callCrm({ action: 'update', leadId: sync.leadId, fields: ctx.fields() });
        const statusName = statusNameOf(result);
        save({ ...sync, stage: sync.stage + 1, statusName, lastError: undefined });
        const expected = CRM_STAGES[sync.stage];
        if (statusName && statusName.toLowerCase() !== expected.toLowerCase()) {
          console.warn(
            `[crm] Lead ${sync.leadId} is at "${statusName}" in the CRM; the journey expects "${expected}". ` +
              'Reorder the CRM process statuses to match the journey.'
          );
        }
        console.info(`[crm] Lead ${sync.leadId} moved to "${statusName || expected}"`);
      }
    };

    // Attach documents while the lead is in the stage just before `target`
    // (MyKad & selfies: before Document Collection Pending; documents: before Credit Approval).
    if (documents.length > 0) {
      await advanceTo(Math.max(CRM_STAGE.NEW_LEAD, target - 1));
      for (const doc of documents) {
        if (sync.uploadedDocs?.includes(doc.key)) continue;
        try {
          const { fileId } = await uploadDocument(sync.leadId!, doc);
          save({ ...sync, uploadedDocs: [...(sync.uploadedDocs || []), doc.key] });
          console.info(`[crm] Uploaded ${doc.fileName} to lead ${sync.leadId} (FileId ${fileId})`);
        } catch (err) {
          // A failed attachment must not stop the lead from progressing.
          const message = err instanceof Error ? err.message : String(err);
          console.error(`[crm] upload of ${doc.fileName} failed:`, message);
          save({ ...sync, lastError: message });
        }
      }
    }

    await advanceTo(target);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[crm] sync failed:', message);
    save({ ...sync, lastError: message });
  }
  return sync;
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Create the lead if needed, then advance it until it reaches `target`.
 * `documents` are attached to the lead just before its final move to `target`.
 * Resolves with the resulting sync state; never rejects, because CRM problems
 * must not block the customer.
 */
export function syncCrmLead(
  target: number,
  documents: CrmDocument[],
  ctx: CrmSyncContext
): Promise<CrmLeadSync> {
  const run = queue.then(() => runSync(ctx, target, documents));
  queue = run.catch((err) => console.error('[crm] sync error:', err));
  return run.catch(() => ctx.get());
}

/**
 * Sync context for a submitted application, used by the consent and document
 * links the RM sends from the CRM. The lead state lives on the application record
 * (not in this browser), so the link works on the director's or customer's own phone.
 */
export function applicationCrmContext(
  app: { brn: string; companyName: string; product: string; crm?: CrmLeadSync },
  fields: Record<string, unknown>,
  persist: (sync: CrmLeadSync) => void
): CrmSyncContext {
  let current: CrmLeadSync = app.crm && app.crm.brn === app.brn ? app.crm : { brn: app.brn, stage: 0 };
  return {
    get: () => current,
    set(sync) {
      current = sync;
      persist(sync);
    },
    fields: () => ({ brn: app.brn, ...fields }),
    lead: () => ({ leadName: app.companyName || app.brn, productId: app.product }),
  };
}
