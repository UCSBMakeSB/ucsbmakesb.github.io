import { notFound } from "next/navigation";
import OasisApp from "../../../../components/oasis/oasis-app";

export default async function OasisPage({ params }) {
  const { section } = await params;
  if (
    section?.length > 1 ||
    (section?.[0] && !["profile", "team"].includes(section[0]))
  ) {
    notFound();
  }

  return <OasisApp />;
}
