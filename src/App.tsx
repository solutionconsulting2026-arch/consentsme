import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { DirectorConsentLink } from './DirectorConsentLink';
import { LeadConsentLink } from './LeadConsentLink';
import { readLeadLink } from './lib/lead';

/**
 * Two ways in:
 *  - Open link, with or without a CRM lead ID (like the site visit): /?leadid=8990 (or /consent?leadid=8990)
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
            <LeadConsentLink link={lead} />
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
