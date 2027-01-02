import { useEffect, useLayoutEffect, useState } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { supabase } from './supabaseClient.js'

import Dashboard from './routes/Dashboard.jsx'
import GalleryNew from './routes/GalleryNew.jsx'
import GalleryDetail from './routes/GalleryDetail.jsx'
import GallerySettings from './routes/GallerySettings.jsx'
import GalleryActivity from './routes/GalleryActivity.jsx'
import GalleryPeople from './routes/GalleryPeople.jsx'
import Account from './routes/Account.jsx'
import Bookmarked from './routes/Bookmarked.jsx'
import PoseLibrary from './routes/PoseLibrary.jsx'
import Messages from './routes/Messages.jsx'
import PosePinReset, { AFTER_LOGIN_KEY } from './routes/PosePinReset.jsx'
import Clients from './routes/Clients.jsx'
import ClientDetail from './routes/ClientDetail.jsx'
import ContractDetail from './routes/ContractDetail.jsx'
import Sessions from './routes/Sessions.jsx'
import SubmitForm from './routes/SubmitForm.jsx'
import ReviewForm from './routes/ReviewForm.jsx'
import ShotListPage from './routes/ShotListPage.jsx'
import ShotListStopEmails from './routes/ShotListStopEmails.jsx'
import MessagesStopEmails from './routes/MessagesStopEmails.jsx'
import ClientPortalShotLists from './routes/ClientPortalShotLists.jsx'
import ClientPortalMessages from './routes/ClientPortalMessages.jsx'
import SessionDetail from './routes/SessionDetail.jsx'
import InvoiceEditor from './routes/InvoiceEditor.jsx'
import Financials from './routes/Financials.jsx'
import Admin from './routes/Admin.jsx'
import ClientGallery from './routes/ClientGallery.jsx'
import ClientGalleryView from './routes/ClientGalleryView.jsx'
import Login from './routes/Login.jsx'
import PrivacyPolicy from './routes/PrivacyPolicy.jsx'
import SignContract from './routes/SignContract.jsx'
import DownloadZip from './routes/DownloadZip.jsx'
import TermsOfService from './routes/TermsOfService.jsx'
import ClientPortalGalleries from './routes/ClientPortalGalleries.jsx'
import ClientPortalContracts from './routes/ClientPortalContracts.jsx'
import ClientPortalContractDetail from './routes/ClientPortalContractDetail.jsx'
import ClientPortalQuestionnaires from './routes/ClientPortalQuestionnaires.jsx'
import ClientPortalQuestionnaireAnswers from './routes/ClientPortalQuestionnaireAnswers.jsx'
import ClientPortalInvoices from './routes/ClientPortalInvoices.jsx'
import ClientPortalInvoiceDetail from './routes/ClientPortalInvoiceDetail.jsx'
import ClientPortalRedirect from './routes/ClientPortalRedirect.jsx'
import ClientPortalMore from './routes/ClientPortalMore.jsx'
import ClientPortalHome from './routes/ClientPortalHome.jsx'
import ClientPortalSessions from './routes/ClientPortalSessions.jsx'
import ClientPortalSession from './routes/ClientPortalSession.jsx'
import SignupBooking from './routes/SignupBooking.jsx'
import AllSessionsBooking from './routes/AllSessionsBooking.jsx'
import PageWrapper from './components/layout/PageWrapper.jsx'
import SignupLiveStatus from './routes/SignupLiveStatus.jsx'
import CustomDomainRoot from './routes/CustomDomainRoot.jsx'
import { isAppHost } from './utils/isAppHost.js'
import { applyTheme, subscribeTheme } from './utils/theme.js'
import { useCustomDomainFavicon } from './hooks/useCustomDomainFavicon.js'
import { useCustomDomainAccessGate } from './hooks/useCustomDomainAccessGate.js'
import MicrositeEditor from './routes/MicrositeEditor.jsx'
import MicrositePreviewPage from './routes/MicrositePreviewPage.jsx'
import Tools from './routes/Tools.jsx'
import CollageEditor from './routes/CollageEditor.jsx'
import CollageList from './routes/CollageList.jsx'
import AdList from './routes/AdList.jsx'
import AdNew from './routes/AdNew.jsx'
import AdEditor from './routes/AdEditor.jsx'
import OrderPage from './routes/OrderPage.jsx'
import OrderPlaced from './routes/OrderPlaced.jsx'
import OrderSetup from './routes/OrderSetup.jsx'
import BoothScreen from './routes/BoothScreen.jsx'
import PickedPhotos from './routes/PickedPhotos.jsx'
import BoothShow from './routes/BoothShow.jsx'

const RECOVERY_KEY = 'fv-password-recovery'

// The "Forgot PIN?" email link: sign in first if needed, then come back to
// the reset page (the note is kept for 10 minutes, in this tab only).
function rememberResetLink() {
  try { sessionStorage.setItem(AFTER_LOGIN_KEY, `${Date.now()}|${window.location.pathname}${window.location.hash}`) } catch { /* storage blocked */ }
}
function SignInThenReset() {
  rememberResetLink()
  return <Navigate to="/login" replace />
}
function afterLoginPath() {
  try {
    const [at, path] = (sessionStorage.getItem(AFTER_LOGIN_KEY) || '').split(/\|(.*)/s)
    if (path && path.startsWith('/pose-pin-reset') && Date.now() - Number(at) < 600000) return path
  } catch { /* storage blocked */ }
  return '/'
}

function ProtectedRoute({ session, children }) {
  // A photographer's custom domain should never expose any part of the
  // internal FinalVault app -- dashboard, galleries, admin, account
  // settings, all of it -- regardless of session state. Without this,
  // any stray link to one of these paths (a browser's autocomplete
  // suggesting an old URL, a typo, a bookmark, a search engine that
  // indexed one) shows FinalVault's own login screen or app chrome on
  // what's supposed to be a client-facing, branded microsite. "/"
  // already resolves this way for a bare visit -- this makes every
  // other internal-app path behave identically instead of only "/".
  if (!isAppHost()) return <CustomDomainRoot />
  if (!session) return <Navigate to="/login" replace />
  return children
}

export default function App() {
  useCustomDomainFavicon()
  useCustomDomainAccessGate()
  const [session, setSession] = useState(undefined)
  // Read recovery flag from sessionStorage on mount — survives the location.replace reload
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(
    () => sessionStorage.getItem(RECOVERY_KEY) === 'true'
  )

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        sessionStorage.setItem(RECOVERY_KEY, 'true')
        setIsPasswordRecovery(true)
        setSession(session)
        window.location.replace('/login')
        return
      }
      if (event === 'USER_UPDATED') {
        sessionStorage.removeItem(RECOVERY_KEY)
        setIsPasswordRecovery(false)
      }
      setSession(session)
    })
    return () => subscription.unsubscribe()
  }, [])

  // Light or dark, on the photographer's own pages only.
  const { pathname } = useLocation()
  useLayoutEffect(() => { applyTheme(pathname, isAppHost()) }, [pathname])
  useEffect(() => subscribeTheme(() => applyTheme(window.location.pathname, isAppHost())), [])

  // The booth monitor shows only what is kept in this browser. It has to open
  // right away at a booth without internet, so it doesn't wait for the sign-in.
  if (window.location.pathname === '/tools/booth/screen' && isAppHost()) return <BoothShow />
  if (session === undefined) return null

  return (
    <Routes>
      <Route path="/login" element={
        !isAppHost()
          // Same reasoning as ProtectedRoute above -- /login isn't wrapped
          // in it (there's no session to protect it from), but it's just
          // as much an internal-app-only path and needs the same guard.
          ? <CustomDomainRoot />
          : session && !isPasswordRecovery
            ? <Navigate to={afterLoginPath()} replace />
            : <Login isPasswordRecovery={isPasswordRecovery} onPasswordUpdated={() => {
                sessionStorage.removeItem(RECOVERY_KEY)
                setIsPasswordRecovery(false)
              }} />
      } />

      <Route path="/" element={
        isAppHost()
          ? <ProtectedRoute session={session}>
              <PageWrapper session={session}><Dashboard /></PageWrapper>
            </ProtectedRoute>
          : <CustomDomainRoot />
      } />
      <Route path="/galleries/new" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><GalleryNew /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/galleries/:id" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><GalleryDetail /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/galleries/:id/settings" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><GallerySettings /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/galleries/:id/people" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><GalleryPeople /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/galleries/:id/activity" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><GalleryActivity /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/messages" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session} fill><Messages /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/messages/:id" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session} fill><Messages /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/pose-library" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><PoseLibrary /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/pose-pin-reset" element={
        !isAppHost()
          ? <CustomDomainRoot />
          : session
            ? <PageWrapper session={session}><PosePinReset /></PageWrapper>
            : <SignInThenReset />
      } />
      <Route path="/bookmarked" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><Bookmarked /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/account" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><Account /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/admin" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><Admin /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<TermsOfService />} />
      <Route path="/g/:token" element={<ClientGallery />} />
      <Route path="/g/:token/view" element={<ClientGalleryView />} />

      <Route path="/sign/:token" element={<SignContract />} />
      <Route path="/download/:jobId" element={<DownloadZip />} />
      <Route path="/submit/:token" element={<SubmitForm />} />
      <Route path="/review/:token" element={<ReviewForm />} />
      <Route path="/poses/:token" element={<ShotListPage />} />
      <Route path="/poses/:token/stop-emails" element={<ShotListStopEmails />} />
      <Route path="/stop-message-emails" element={<MessagesStopEmails />} />
      <Route path="/client/:token" element={<ClientPortalRedirect />} />
      <Route path="/book/:token" element={<SignupBooking />} />
      <Route path="/book/all/:token" element={<AllSessionsBooking />} />
      <Route path="/client/:token/galleries" element={<ClientPortalGalleries />} />
      <Route path="/client/:token/contracts" element={<ClientPortalContracts />} />
      <Route path="/client/:token/contracts/:contractId" element={<ClientPortalContractDetail />} />
      <Route path="/client/:token/questionnaires" element={<ClientPortalQuestionnaires />} />
      <Route path="/client/:token/questionnaires/:submissionId" element={<ClientPortalQuestionnaireAnswers />} />
      <Route path="/client/:token/shot-lists" element={<ClientPortalShotLists />} />
      <Route path="/client/:token/messages" element={<ClientPortalMessages />} />
      <Route path="/client/:token/messages/:sessionId" element={<ClientPortalMessages />} />
      <Route path="/client/:token/invoices" element={<ClientPortalInvoices />} />
      <Route path="/client/:token/invoices/:invoiceId" element={<ClientPortalInvoiceDetail />} />
      <Route path="/client/:token/more" element={<ClientPortalMore />} />
      <Route path="/client/:token/home" element={<ClientPortalHome />} />
      <Route path="/client/:token/sessions" element={<ClientPortalSessions />} />
      <Route path="/client/:token/sessions/:sessionId" element={<ClientPortalSession />} />
      <Route path="/clients" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><Clients /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/clients/:id" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><ClientDetail /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/contracts/:id" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><ContractDetail /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/sessions" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><Sessions /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/sessions/:id" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><SessionDetail /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/financials" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><Financials session={session} /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/invoices/new" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><InvoiceEditor key="new" /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/invoices/:id" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><InvoiceEditor /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/tools" element={
        <ProtectedRoute session={session}>
          <PageWrapper session={session}><Tools session={session} /></PageWrapper>
        </ProtectedRoute>
      } />
      <Route path="/order/:slug" element={<OrderPage />} />
      <Route path="/picks/:token" element={<PickedPhotos />} />
      <Route path="/photos/:token" element={<ClientGalleryView personal />} />
      <Route path="/order/:slug/:token" element={<OrderPlaced />} />
      <Route path="/tools/orders" element={
        <ProtectedRoute session={session}>
          <OrderSetup session={session} />
        </ProtectedRoute>
      } />
      <Route path="/tools/booth" element={
        <ProtectedRoute session={session}>
          <BoothScreen session={session} />
        </ProtectedRoute>
      } />
      <Route path="/tools/collage" element={
        <ProtectedRoute session={session}>
          <CollageList />
        </ProtectedRoute>
      } />
      <Route path="/tools/collage/:id" element={
        <ProtectedRoute session={session}>
          <CollageEditor session={session} />
        </ProtectedRoute>
      } />
      <Route path="/tools/ads" element={
        <ProtectedRoute session={session}>
          <AdList />
        </ProtectedRoute>
      } />
      <Route path="/tools/ads/new" element={
        <ProtectedRoute session={session}>
          <AdNew />
        </ProtectedRoute>
      } />
      <Route path="/tools/ads/:id" element={
        <ProtectedRoute session={session}>
          <AdEditor session={session} />
        </ProtectedRoute>
      } />
      <Route path="/sessions/signups/:id/status" element={
        <ProtectedRoute session={session}>
          <SignupLiveStatus />
        </ProtectedRoute>
      } />
      <Route path="/website" element={
        <ProtectedRoute session={session}>
          <MicrositeEditor />
        </ProtectedRoute>
      } />
      <Route path="/website/preview" element={
        <ProtectedRoute session={session}>
          <MicrositePreviewPage />
        </ProtectedRoute>
      } />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
