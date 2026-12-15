import type { FinancingConcept, ProductId } from './theme';

export type Step = 'product' | 'business' | 'details' | 'review' | 'submitted';

export interface UploadedDraftDocument {
  id: string;
  category: 'BANK_STATEMENT' | 'SSM_DOCS' | 'FINANCIALS';
  fileName: string;
  sizeBytes: number;
  bank?: string;
  fromMonth?: string;
  toMonth?: string;
  uploadedAt: string;
}

export interface DirectorMyKadUpload {
  directorId: string;
  frontFileName?: string;
  frontDataUrl?: string;
  backFileName?: string;
  backDataUrl?: string;
  selfieFileName?: string;
  selfieDataUrl?: string;
}

/**
 * Business owner consent. Every director/shareholder with 25% or more must consent
 * (credit check + PDPA) before documents are collected. Directors under 25% are
 * inactive and need no consent. Consent is collected after the application is
 * submitted: the RM sends each director a consent link from the CRM.
 */
export type DirectorConsentStatus = 'PENDING' | 'SMS_SENT' | 'CONSENTED' | 'MANUAL';

export interface DirectorConsent {
  directorId: string;
  status: DirectorConsentStatus;
  mobile?: string;
  /** 16-digit reference ID sent by SMS to non-applicant directors. */
  referenceId?: string;
  sentAt?: string;
  consentedAt?: string;
  method?: 'IN_APP' | 'SMS_LINK' | 'MANUAL';
  faceMatchAttempts?: number;
  faceMatchScore?: number;
}

export interface CompanyProfile {
  name: string;
  entityType: string;
  incorporationDate: string;
  msic: { code: string; description: string };
  registeredAddress: string;
  paidUpCapital: number;
  operatingAddress: string;
  sameAsRegistered: boolean;
  employees: string;
  annualTurnover: string;
  website?: string;
  source?: 'SSM' | 'CTOS' | 'MANUAL';
}

export interface Director {
  id: string;
  name: string;
  nric: string;
  role: string;
  sharePct: number;
  direct: boolean;
  source?: 'CTOS' | 'MANUAL';
}

export interface PrescreenResponse {
  customerType: 'ETB' | 'NTB';
  ongoingApplication: boolean;
  ongoingRef?: string;
  ongoingStatus?: string;
  ongoingRm?: string;
  ongoingRmPhone?: string;
  ongoingRmEmail?: string;
  ssmUnavailable?: boolean;
  ctosNoRecord?: boolean;
  company: {
    name: string;
    entityType: string;
    incorporationDate: string;
    msic: { code: string; description: string };
    registeredAddress: string;
    paidUpCapital: number;
  };
  directors: {
    id: string;
    name: string;
    nric: string;
    role: string;
    sharePct: number;
    direct: boolean;
  }[];
}

export interface DraftApplication {
  draftId: string;
  step: Step;
  productId: ProductId;
  concept: FinancingConcept;
  business: {
    brn: string;
    incorporationDate: string;
    mobile: string;
    email: string;
    otpVerified: boolean;
  };
  prescreen?: PrescreenResponse;
  company: CompanyProfile;
  directors: Director[];
  contactDirectorId?: string;
  financing: {
    amount: number;
    tenureMonths: number;
    purpose: string;
    purposeOther?: string;
  };
  consents: {
    credit: boolean;
    pdpa: boolean;
    declaration: boolean;
    marketing: boolean;
    /** Product Disclosure Sheet read. */
    pds?: boolean;
    /** Terms & Conditions read. */
    tnc?: boolean;
  };
  directorConsents?: Record<string, DirectorConsent>;
  /** e-Invoice readiness (LHDN). */
  einvoice?: { registered?: 'YES' | 'NO'; tin?: string };
  documents?: UploadedDraftDocument[];
  deferDocuments?: boolean;
  mykadUploads?: Record<string, DirectorMyKadUpload>;
  preferredBranchId?: string;
  detailsConfirmed?: boolean;
  crm?: CrmLeadSync;
}

/** CRMNEXT lead sync state. stage: 0 none, 1 New Lead, 2 Pending Consent,
 * 3 Document Collection Pending, 4 Credit Approval in Progress. */
export interface CrmLeadSync {
  brn: string;
  leadId?: string;
  stage: number;
  lastError?: string;
  updatedAt?: string;
  /** Keys of documents already uploaded to the lead (prevents duplicates on retry). */
  uploadedDocs?: string[];
  /** Status name the CRM itself returned on the last update. */
  statusName?: string;
}

export type CrmStage =
  | 'LEAD_RECEIVED'
  | 'PENDING_CONSENT'
  | 'PENDING_DOCUMENTS'
  | 'APPLICATION_RECEIVED'
  | 'PENDING_AIP_ACCEPTANCE'
  | 'PENDING_SITE_VISIT'
  | 'RMTL_CONCURRENCE'
  | 'PENDING_CREDIT_ASSESSMENT'
  | 'APPROVED'
  | 'DECLINED';

export type TaskType =
  | 'DIRECTOR_CONSENT'
  | 'DOCUMENT_UPLOAD'
  | 'DIRECTOR_EKYC'
  | 'UPLOAD_BANK_STATEMENTS'
  | 'UPLOAD_SUPPORTING_DOC'
  | 'AIP_OFFER'
  | 'SITE_VISIT_SCHEDULE';

export type TaskStatus = 'OPEN' | 'DONE' | 'DONE_BY_RM';

export interface ApplicationTask {
  id: string;
  type: TaskType;
  status: TaskStatus;
  dueDate?: string;
  payload: Record<string, any>;
}

export interface AipOffer {
  amount: number;
  tenureMonths: number;
  ratePct: number;
  instalment: number;
  validUntil: string;
  conditions: string[];
  status: 'OFFERED' | 'ACCEPTED' | 'DECLINED' | 'CHANGE_REQUESTED';
  declineReason?: string;
  changeRequest?: { amount: number; tenure: number; comment: string };
}

export interface TrackedDirector {
  id: string;
  name: string;
  nric: string;
  kycStatus: 'PENDING' | 'LINK_SENT' | 'VERIFIED' | 'MISMATCH';
  kycToken?: string;
  role?: string;
  sharePct?: number;
  /** The director who filled in the application. */
  isApplicant?: boolean;
  /** Applicant, or 25% or more: must consent before documents are requested. */
  consentRequired?: boolean;
  /** Consent state, set when the RM sends the consent link from the CRM. */
  consent?: DirectorConsent;
}

export interface UploadedDocumentMeta {
  docId: string;
  fileName: string;
  sizeBytes: number;
  bank?: string;
  fromMonth?: string;
  toMonth?: string;
  taskId: string;
  uploadedAt: string;
}

export interface TrackedApplication {
  ref: string;
  companyName: string;
  brn: string;
  product: ProductId;
  amount: number;
  tenureMonths: number;
  concept: FinancingConcept;
  scorecard: 'SME_FAST_200K' | 'IPINTAS';
  stage: CrmStage;
  declineCategory?: string;
  assignedRm: {
    name: string;
    phone: string;
    email: string;
  };
  takenOverBy?: string;
  tasks: ApplicationTask[];
  aip?: AipOffer;
  directors: TrackedDirector[];
  documents: UploadedDocumentMeta[];
  activity: { at: string; text: string }[];
  /** Applicant's mobile on file: the document link sends its OTP here. */
  applicantMobile?: string;
  /** e-Invoice readiness, captured with the document upload link. */
  einvoice?: { registered?: 'YES' | 'NO'; tin?: string };
  /** CRMNEXT lead created when the application was submitted. */
  crm?: CrmLeadSync;
}

export interface ApiError {
  code: string;
  message: string;
}
