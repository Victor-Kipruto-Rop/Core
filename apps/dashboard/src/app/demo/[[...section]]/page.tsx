import { notFound } from "next/navigation";
import { isDemoSection } from "@/features/demo/model";
import { DemoApp } from "@/features/demo/demo-app";

export default async function DemoPage({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const { section } = await params;
  const key = section?.[0] ?? "overview";
  if (!isDemoSection(key) || (section?.length ?? 0) > 1) notFound();
  return <DemoApp section={key} />;
}
