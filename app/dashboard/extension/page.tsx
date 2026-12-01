import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { ExtensionInstallPanel } from "@/components/dashboard/ExtensionInstallPanel";

export default function DashboardExtensionPage() {
  return (
    <DashboardShell
      variant="user"
      pageTitle="Tool Launcher & Ahrefs SEO Bar"
      pageSubtitle="Download once to launch tools in one click and unlock the Orbyt Rush Ahrefs Bar + Google SERP overlay"
    >
      <ExtensionInstallPanel />
    </DashboardShell>
  );
}
