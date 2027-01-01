import { notFound } from "next/navigation";
import OasisHome from "../../../../components/oasis/home";
import OasisProfile from "../../../../components/oasis/profile";

export default async function OasisPage({ params }) {
  const { section } = await params;
  if (!section?.length) return <OasisHome />;
  if (section.length === 1 && section[0] === "profile") {
    return <OasisProfile />;
  }
  if (section.length === 1 && section[0] === "team") {
    return (
      <section className="oasis-home" aria-labelledby="team-title">
        <h1 id="team-title">Team</h1>
        <p className="oasis-intro">Team management is coming soon.</p>
      </section>
    );
  }
  notFound();
}
