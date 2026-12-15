import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { DirectorConsentLink } from './DirectorConsentLink';
import { LeadConsentLink } from './LeadConsentLink';
import { LinkShell } from './components/LinkShell';
import { Notice } from './components/Notice';
import { readLeadLink } from './lib/lead';

/**
 * Two ways in:
 *  - From the CRM with a lead ID, like the site visit: /?leadid=8990 (or /consent?leadid=8990)
 *  - From the online application: /consent/:ref/:directorId
 */
export default function App() {
  const lead = readLeadLink();
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/consent/:ref/:directorId" element={<DirectorConsentLink />} />
        <Route
          path="*"
          element={
            lead ? (
              <LeadConsentLink link={lead} />
            ) : (
              <LinkShell>
                <Notice tone="danger" title="Link not valid" text="Open the consent link from your SMS." />
              </LinkShell>
            )
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
