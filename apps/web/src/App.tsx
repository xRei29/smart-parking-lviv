import { Navigate, Route, Routes } from "react-router";
import { FinesPage } from "./account/FinesPage";
import { PaymentsPage } from "./account/PaymentsPage";
import { RequireRole } from "./account/RequireRole";
import { SessionPage } from "./account/SessionPage";
import { VehiclesPage } from "./account/VehiclesPage";
import { AppShell } from "./layouts/AppShell";
import { AuthLayout } from "./layouts/AuthLayout";
import { PageLayout } from "./layouts/PageLayout";
import { PublicLayout } from "./layouts/PublicLayout";
import { AdminPage } from "./staff/AdminPage";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { MapPage } from "./pages/MapPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { RegisterPage } from "./pages/RegisterPage";
import { SecurityPage } from "./pages/SecurityPage";
import { SupportPage } from "./pages/SupportPage";
import { InspectorScreen } from "./pages/InspectorScreen";
import { OverviewPage } from "./pages/driver/OverviewPage";

/**
 * The pages of the site: a start page, sign-in and registration, the map (open to everyone),
 * and a section for each role. The role is checked by `RequireRole`.
 */
export function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<LandingPage />} />
        <Route path="support" element={<SupportPage />} />
      </Route>

      <Route element={<AuthLayout />}>
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
      </Route>

      <Route element={<AppShell />}>
        <Route path="map" element={<MapPage />} />

        <Route element={<RequireRole role="driver" />}>
          <Route path="app" element={<OverviewPage />} />
          <Route path="app" element={<PageLayout />}>
            <Route path="session" element={<SessionPage />} />
            <Route path="vehicles" element={<VehiclesPage />} />
            <Route path="payments" element={<PaymentsPage />} />
            <Route path="fines" element={<FinesPage />} />
          </Route>
        </Route>

        <Route element={<RequireRole role={["inspector", "admin"]} />}>
          <Route path="security" element={<SecurityPage />} />
        </Route>

        <Route element={<RequireRole role="inspector" />}>
          <Route path="inspector" element={<InspectorScreen />} />
        </Route>

        <Route element={<RequireRole role="admin" />}>
          <Route path="admin" element={<AdminPage />} />
        </Route>
      </Route>

      <Route path="planner" element={<Navigate to="/map" replace />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
