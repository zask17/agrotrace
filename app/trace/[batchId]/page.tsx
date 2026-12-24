import PublicTrace from "@/components/public-trace";

export default async function PublicTraceRoute({
  params,
}: {
  params: Promise<{ batchId: string }>;
}) {
  const { batchId } = await params;
  return <PublicTrace batchId={decodeURIComponent(batchId)} />;
}
