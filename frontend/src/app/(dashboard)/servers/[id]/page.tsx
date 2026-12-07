import { Suspense } from "react";
import { ServerDetail } from "@/components/servers/server-detail";
import { LoadingState } from "@/components/ui/states";

export const metadata = { title: "Serveur · CloudOps Manager" };

/**
 * The server id is only known at request time: with cacheComponents,
 * reading params must happen inside a Suspense boundary.
 */
export default function ServerPage({ params }: PageProps<"/servers/[id]">) {
  return (
    <Suspense fallback={<LoadingState />}>
      <ServerFromParams params={params} />
    </Suspense>
  );
}

async function ServerFromParams({
  params,
}: {
  params: PageProps<"/servers/[id]">["params"];
}) {
  const { id } = await params;
  return <ServerDetail id={id} />;
}
