# RHB SME Financing — Business owner consent link

Standalone app for the consent link the RM sends from the CRM after an SME financing application is submitted.

**Path:** `/consent/:ref/:directorId` · one link per business owner (the applicant, and every director or shareholder with 25% or more).

## Flow

| Step | What the director does |
|---|---|
| Verify | Mobile number, 16-digit reference ID from the SMS, last 4 MyKad digits |
| OTP | 6-digit OTP to the SMS mobile |
| Consent | MyKad front and back, selfie, credit check (CTOS & CCRIS) and PDPA consent, face match (2 attempts) |

The link expires 5 days after the SMS. When the last owner consents, the CRMNEXT lead moves to **Document Collection Pending** and the RM can send the document link (documentsuploadsme). MyKad and selfie images are attached to the lead.

## Hosting

Built with `base: '/consent/'` and served under the main SME Financing domain (its `vercel.json` rewrites `/consent/*` here). Same domain means it shares the `/api/crm` proxy and, in demo mode, the main app's demo data.

```bash
npm install
npm run dev -- --port 5174   # http://127.0.0.1:5174/consent/APP-2026-01801/dir-1
npm run build                # dist/consent
```

| Variable | Use |
|---|---|
| `VITE_DEMO_MODE` | `true` shows demo helpers (fill from SMS, sample MyKad) |
| `VITE_API_BASE` | Empty: demo data of the main app. Set: back-end API (see `API_CONTRACT.md`, section 6, in the main repo) |

## Link from the CRM with a lead ID

Like the site visit app, this app opens straight from the CRM with the lead ID in the URL. Without a lead ID it still opens and works end to end; nothing is sent to the CRM.

```
https://consentsme.vercel.app/?leadid=<LeadId>
```

Without `name`, the link is for the primary contact director of the demo company, **Siti Binti Kassim** (Managing Director), with her name and mobile number pre-filled. She confirms with the **last 4 digits of her MyKad** and an OTP, then:

- **MyKad (one photo, front):** uploaded as a file on a computer, scanned with the camera on a phone.
- **Selfie:** webcam on a computer, front camera with a guided liveness check on a phone.
- **AI OCR** reads name, MyKad number and address from the MyKad into a "Confirm your details" card, with contact number and email; she can correct any field.

Optional parameters: `name`, `mykad` (full number, checked against the last 4 digits), `mobile`, `email`, `role`, `company`, `amount`, `app` (application name, default "SME Online Financing"), `product` (facility), `tenure` (months, default 60), `type` (`islamic` for Islamic, otherwise Conventional), `ref` (Reference ID sent by SMS, default `SME` + the lead ID padded to 10 digits), `ssm` (company registration no.), `share` (ownership %), `appointed` (date of appointment, YYYY-MM-DD).

Screens follow the customer app: Login (mobile, Reference ID, last 4 of MyKad) → OTP → Pending consent → Application details (approve / decline) → Give Consent (1 MyKad upload, 2 facial recognition, 3 business owner details, 4 ownership & source of income) → T&C acknowledgement → Submit.
`advance=0` attaches the files to the lead without the update call (the update is what maps the fields and moves the status).

### CRM mapping

MyKad and selfie are uploaded to the DMS first (`/api/v1/document/6/{leadId}`); each upload returns a file ID. One update then sends:

| Value | CRM field |
|---|---|
| Director name (OCR) | `Lea_ex7_2` |
| MyKad number (OCR) | `Lea_ex9_186` |
| Address (OCR) | `Address` |
| eKYC status (`Completed`) | `Lea_ex7_81` |
| Contact number | `Lea_ex3_54` |
| Email | `SecondaryEmail` |
| MyKad file ID | `Lea_ex11_19` |
| Selfie file ID | `Lea_ex11_22` |

Files are attached to the lead (CRMNEXT document API) and the lead moves to its next status. CRM calls go through the main SME Financing app's `/api/crm` proxy, which holds the CRM credentials and accepts browser calls only from this app's domain. No CRM credentials are kept in this repository or this Vercel project.
