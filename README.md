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

The owner verifies with the **last 4 digits of their MyKad and their mobile number**, then an OTP. When the link carries `mykad` and `mobile`, the entries must match them. Optional parameters: `name`, `mykad` (full number, checked against the last 4 digits), `mobile`, `company`, `amount`.
`advance=0` attaches the files to the lead without moving its status (use it when several business owners each get a link and only the last should move the lead on).

Files are attached to the lead (CRMNEXT document API) and the lead moves to its next status. CRM calls go through the main SME Financing app's `/api/crm` proxy, which holds the CRM credentials and accepts browser calls only from this app's domain. No CRM credentials are kept in this repository or this Vercel project.
