import Link from "next/link";
import { Header, Footer } from "../../components/page-layout";

// Applications are closed. This replaces the application form; the old form,
// draft saving and sign-up flow are no longer reachable from here.
export default function Apply() {
  return (
    <>
      <Header fixed />
      <main id="main" className="auth-page">
        <section className="auth-card" aria-labelledby="apply-closed-title">
          <p className="auth-eyebrow">MakeSB 2027 / Application</p>
          <h1 id="apply-closed-title">Applications are closed</h1>
          <p className="auth-intro">
            Thanks for your interest in MakeSB! If you applied, please wait on
            your portal for decisions.
          </p>
          <p className="auth-footer">
            <Link href="/portal/">Go to your portal</Link>
          </p>
        </section>
      </main>
      <Footer />
    </>
  );
}
