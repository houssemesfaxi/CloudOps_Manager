import { DashboardView } from "@/components/dashboard/dashboard-view";
import { ApiStatus } from "./api-status";

export const metadata = { title: "Dashboard · CloudOps Manager" };

/** Dashboard (step 18): API by member A, page and charts by member B. */
export default function DashboardPage() {
  return (
    <>
      <DashboardView />
      <div className="mt-4 max-w-md">
        <ApiStatus />
      </div>
    </>
  );
}
