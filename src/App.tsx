import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { DirectorConsentLink } from './DirectorConsentLink';
import { LinkShell } from './components/LinkShell';
import { Notice } from './components/Notice';

/** Consent link sent by the RM from the CRM: /consent/:ref/:directorId */
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/consent/:ref/:directorId" element={<DirectorConsentLink />} />
        <Route
          path="*"
          element={
            <LinkShell>
              <Notice tone="danger" title="Link not valid" text="Open the consent link from your SMS." />
            </LinkShell>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
