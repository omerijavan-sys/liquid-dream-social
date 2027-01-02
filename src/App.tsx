import { isPlayBuild } from "@/utils/playStore";
import RouteSeo from "./components/RouteSeo";
import ServiceStatusGate from "@/components/ServiceStatusGate";
import QuietHoursSync from "./features/notifications/QuietHoursSync";
import AppealsPage from "./features/safety/AppealsPage";
import BanGate from "./components/BanGate";
import MfaGate from "./features/security/MfaGate";
import LoginRecorder from "./features/security/LoginRecorder";
import { PinHost } from "@/components/WalletPin";
import PostMusicGuard from "./components/PostMusicGuard";
import ConsentGate from "./components/ConsentGate";
import NativeMediaPicker from "./components/NativeMediaPicker";
import { lazy, Suspense } from "react";
import type React from "react";
import SplashLoader from "@/components/SplashLoader";
import AuroraVoiceHost from "@/components/AuroraVoiceHost";
import ReferralClaimer from "@/features/referrals/ReferralClaimer";
import ShareReceiver from "@/features/connect/ShareReceiver";
import BackButtonHandler from "@/components/BackButtonHandler";
import DeepLinkHandler from "@/features/links/DeepLinkHandler";
import NativeAuthBridge from "@/components/NativeAuthBridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
const LivePage = lazy(() => import("@/pages/LivePage"));
const PostPage = lazy(() => import("@/pages/PostPage"));
const FindFriendsPage = lazy(() => import("@/features/contacts/FindFriendsPage"));
const LanguagePage = lazy(() => import("@/features/i18n/LanguagePage"));
const FundraisersPage = lazy(() => import("@/features/fundraisers/FundraisersPage"));
const InsightsPage = lazy(() => import("@/features/creator/InsightsPage"));
const EarningsPage = lazy(() => import("@/features/creator/EarningsPage"));
const PlayPremiumPage = lazy(() => import("@/features/play/PlayPremiumPage"));
const VerificationRequestPage = lazy(() => import("@/features/creator/VerificationRequestPage"));
const StartFundraiserPage = lazy(() => import("@/features/fundraisers/StartFundraiserPage"));
const FundraiserPage = lazy(() => import("@/features/fundraisers/FundraiserPage"));
const BlendsPage = lazy(() => import("@/features/blend/BlendsPage"));
const BlendFeedPage = lazy(() => import("@/features/blend/BlendFeedPage"));
const FriendMapPage = lazy(() => import("@/features/friendmap/FriendMapPage"));
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { MuteProvider } from "@/contexts/MuteContext";
import { installSingleVideoGuard } from "@/utils/videoManager";

installSingleVideoGuard();
import { OnlineProvider } from "@/contexts/OnlineContext";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
const AuthPage = lazy(() => import("./pages/AuthPage"));
const WelcomePage = lazy(() => import("./pages/WelcomePage"));
const InvitePage = lazy(() => import("@/features/referrals/InvitePage"));
const MessagesPage = lazy(() => import("./pages/MessagesPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const AccountsCenterPage = lazy(() => import("./pages/AccountsCenterPage"));
const ForgePage = lazy(() => import("./pages/ForgePage"));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage"));
const LegalPage = lazy(() => import("./pages/LegalPage"));
const DeleteAccountPage = lazy(() => import("./pages/DeleteAccountPage"));
const AboutPage = lazy(() => import("./pages/AboutPage"));
const WalletPage = lazy(() => import("./pages/WalletPage"));
const ReelsPage = lazy(() => import("./pages/ReelsPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const CallPage = lazy(() => import("./pages/CallPage"));
const GroupCallPage = lazy(() => import("./pages/GroupCallPage"));
const SearchPage = lazy(() => import("./pages/SearchPage"));
const CreatePostPage = lazy(() => import("./pages/CreatePostPage"));
const SportsPage = lazy(() => import("./pages/SportsPage"));
const MoviesPage = lazy(() => import("./pages/MoviesPage"));
const DiscoverPage = lazy(() => import("./pages/DiscoverPage"));
const TopCreatorsPage = lazy(() => import("./pages/TopCreatorsPage"));
const AuraLeaderboardPage = lazy(() => import("./pages/AuraLeaderboardPage"));
const OAuthConsent = lazy(() => import("./pages/OAuthConsent"));
const ConnectPage = lazy(() => import("./pages/ConnectPage"));
const ExtremePage = lazy(() => import("./pages/ExtremePage"));
const AdminPage = lazy(() => import("./pages/AdminPage"));
const CrushPage = lazy(() => import("./pages/CrushPage"));
const RandomVideoChatPage = lazy(() => import("./pages/RandomVideoChatPage"));
const MeetPage = lazy(() => import("./pages/MeetPage"));
const AIBotsPage = lazy(() => import("./pages/AIBotsPage"));
const PublicProfilePage = lazy(() => import("./pages/PublicProfilePage"));
import GlobalRealtimeListener from "./components/GlobalRealtimeListener";
import PremiumSync from "./components/PremiumSync";
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage"));


/** Not needed for the first screen: loaded right after it, so the app opens faster on slow networks. */
const deferred = (load: () => Promise<{ default: React.ComponentType }>) => { const C = lazy(load); const W = () => <Suspense fallback={null}><C /></Suspense>; return W; };
const DPaystackReturn = deferred(() => import("@/components/PaystackReturn"));
const DSpotifyCallback = deferred(() => import("@/components/SpotifyCallback"));
const DDownloadAppPrompt = deferred(() => import("@/components/DownloadAppPrompt"));
const DWebPushPrompt = deferred(() => import("@/components/WebPushPrompt"));
const DNativePush = deferred(() => import("@/components/NativePush"));
const DOnboardingGate = deferred(() => import("@/features/onboarding/OnboardingGate"));
const DUpdateChecker = deferred(() => import("@/components/UpdateChecker"));
const DMiniPlayer = deferred(() => import("@/components/MiniPlayer"));
const DInAppBrowser = deferred(() => import("@/components/InAppBrowser"));
const DNowPlayingPublisher = deferred(() => import("@/components/NowPlayingPublisher"));
const DTeenSync = deferred(() => import("@/features/teen/TeenSync"));
const DTimeManagementWatcher = deferred(() => import("@/features/settings/timeManagement").then((m) => ({ default: m.TimeManagementWatcher })));
const HashtagPage = lazy(() => import("./pages/HashtagPage"));

const PublicLandingPage = lazy(() => import("./pages/PublicLandingPage"));

const queryClient = new QueryClient();

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  const isGuest = localStorage.getItem('guestMode') === 'true';
  
  if (loading) return <SplashLoader />;
  if (!user && !isGuest) return <Navigate to="/welcome" replace />;
  return <>{children}</>;
};

const HomeRoute = () => {
  const { user, loading } = useAuth();
  const isGuest = localStorage.getItem("guestMode") === "true";

  if (loading) return <SplashLoader />;
  return user || isGuest ? <Index /> : <PublicLandingPage />;
};

const AuthRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  if (loading) return <SplashLoader />;
  if (user) {
    const params = new URLSearchParams(window.location.search);
    if (params.get("addAccount") === "1") return <>{children}</>;
    const next = params.get("next");
    const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
    return <Navigate to={safe} replace />;
  }
  return <>{children}</>;
};

const AssistantOverlay = lazy(() => import("./pages/AssistantOverlay"));

/** Android's assistant window (/assistant): just Aurora over the home screen, none of the app around it. */
const AssistantApp = () => (
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={null}><AssistantOverlay /></Suspense>
      </AuthProvider>
    </BrowserRouter>
  </QueryClientProvider>
);

const MainApp = () => (
  <ServiceStatusGate>
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <PinHost />
      <Sonner />
      <BrowserRouter>
        <RouteSeo />
        <BanGate />
        <MfaGate />
        <LoginRecorder />
        <QuietHoursSync />
        <NativeAuthBridge />
        <DeepLinkHandler />
        <BackButtonHandler />
        <NativeMediaPicker />
        <PostMusicGuard />
        <DUpdateChecker />
        {!isPlayBuild() && <DPaystackReturn />}
        <DSpotifyCallback />
        <DMiniPlayer />
        <DInAppBrowser />
        <AuthProvider>
          <ReferralClaimer />
          <ShareReceiver />
          <DOnboardingGate />
          <MuteProvider>
          <OnlineProvider>
          <ConsentGate />
          <GlobalRealtimeListener />
          <PremiumSync />
          <DTeenSync />
          <DNativePush />
          <DWebPushPrompt />
          {!isPlayBuild() && <DDownloadAppPrompt />}
          <AuroraVoiceHost />
          <DNowPlayingPublisher />
          <DTimeManagementWatcher />
          <Suspense fallback={<SplashLoader />}>
          <Routes>
            <Route path="/invite/:code" element={<InvitePage />} />
            <Route path="/post/:id" element={<PostPage />} />
            <Route path="/welcome" element={<AuthRoute><WelcomePage /></AuthRoute>} />
            <Route path="/auth" element={<AuthRoute><AuthPage /></AuthRoute>} />
            <Route path="/" element={<HomeRoute />} />
            <Route path="/forge" element={<ProtectedRoute><ForgePage /></ProtectedRoute>} />
            <Route path="/search" element={<ProtectedRoute><SearchPage /></ProtectedRoute>} />
            <Route path="/tag/:tag" element={<ProtectedRoute><HashtagPage /></ProtectedRoute>} />
            <Route path="/create" element={<ProtectedRoute><CreatePostPage /></ProtectedRoute>} />
            <Route path="/messages" element={<ProtectedRoute><MessagesPage /></ProtectedRoute>} />
            <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
            <Route path="/accounts-center" element={<ProtectedRoute><AccountsCenterPage /></ProtectedRoute>} />
            <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
            <Route path="/wallet" element={isPlayBuild() ? <Navigate to="/" replace /> : <ProtectedRoute><WalletPage /></ProtectedRoute>} />
            <Route path="/terms" element={<LegalPage kind="terms" />} />
            <Route path="/privacy" element={<LegalPage kind="privacy" />} />
            <Route path="/help" element={<LegalPage kind="help" />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/child-safety" element={<LegalPage kind="child-safety" />} />
            <Route path="/delete-account" element={<DeleteAccountPage />} />
            <Route path="/insights" element={<ProtectedRoute><InsightsPage /></ProtectedRoute>} />
            <Route path="/appeals" element={<ProtectedRoute><AppealsPage /></ProtectedRoute>} />
            <Route path="/earnings" element={isPlayBuild() ? <Navigate to="/" replace /> : <ProtectedRoute><EarningsPage /></ProtectedRoute>} />
            <Route path="/play-premium" element={isPlayBuild() ? <ProtectedRoute><PlayPremiumPage /></ProtectedRoute> : <Navigate to="/extreme?tab=verified" replace />} />
            <Route path="/get-verified" element={<ProtectedRoute><VerificationRequestPage /></ProtectedRoute>} />
            <Route path="/language" element={<LanguagePage />} />
            <Route path="/find-friends" element={<ProtectedRoute><FindFriendsPage /></ProtectedRoute>} />
            <Route path="/fundraisers" element={isPlayBuild() ? <Navigate to="/" replace /> : <ProtectedRoute><FundraisersPage /></ProtectedRoute>} />
            <Route path="/fundraisers/new" element={isPlayBuild() ? <Navigate to="/" replace /> : <ProtectedRoute><StartFundraiserPage /></ProtectedRoute>} />
            <Route path="/fundraisers/:id" element={isPlayBuild() ? <Navigate to="/" replace /> : <ProtectedRoute><FundraiserPage /></ProtectedRoute>} />
            <Route path="/blend" element={<ProtectedRoute><BlendsPage /></ProtectedRoute>} />
            <Route path="/blend/:id" element={<ProtectedRoute><BlendFeedPage /></ProtectedRoute>} />
            <Route path="/friend-map" element={<ProtectedRoute><FriendMapPage /></ProtectedRoute>} />
            <Route path="/reels" element={<ProtectedRoute><ReelsPage /></ProtectedRoute>} />
            <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
            <Route path="/profile/:userId" element={<ProtectedRoute><PublicProfilePage /></ProtectedRoute>} />
            <Route path="/call/:userId" element={<ProtectedRoute><CallPage /></ProtectedRoute>} />
            <Route path="/live/new" element={<ProtectedRoute><LivePage /></ProtectedRoute>} />
            <Route path="/live/:id" element={<ProtectedRoute><LivePage /></ProtectedRoute>} />
            <Route path="/gcall/:callId" element={<ProtectedRoute><GroupCallPage /></ProtectedRoute>} />
            <Route path="/sports" element={<ProtectedRoute><SportsPage /></ProtectedRoute>} />
            <Route path="/movies" element={<ProtectedRoute><MoviesPage /></ProtectedRoute>} />
            <Route path="/discover" element={<ProtectedRoute><DiscoverPage /></ProtectedRoute>} />
            <Route path="/top" element={<ProtectedRoute><TopCreatorsPage /></ProtectedRoute>} />
            <Route path="/aura-leaderboard" element={<ProtectedRoute><AuraLeaderboardPage /></ProtectedRoute>} />
            <Route path="/extreme" element={isPlayBuild() ? <Navigate to="/" replace /> : <ProtectedRoute><ExtremePage /></ProtectedRoute>} />
            <Route path="/crush" element={<ProtectedRoute><CrushPage /></ProtectedRoute>} />
            <Route path="/meet" element={isPlayBuild() ? <Navigate to="/" replace /> : <ProtectedRoute><MeetPage /></ProtectedRoute>} />
            <Route path="/adult" element={<Navigate to="/" replace />} />
            <Route path="/random" element={isPlayBuild() ? <Navigate to="/" replace /> : <ProtectedRoute><RandomVideoChatPage /></ProtectedRoute>} />
            <Route path="/adult/video" element={<Navigate to="/random" replace />} />
            <Route path="/bots" element={<ProtectedRoute><AIBotsPage /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute><AdminPage /></ProtectedRoute>} />
            <Route path="/.lovable/oauth/consent" element={<OAuthConsent />} />
            <Route path="/connect" element={<ConnectPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
          </OnlineProvider>
          </MuteProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
  </ServiceStatusGate>
);

const App = () => (window.location.pathname === "/assistant" ? <AssistantApp /> : <MainApp />);

export default App;
