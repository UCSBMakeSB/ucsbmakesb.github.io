// Applications are closed, so the application form is gone for now. The portal
// still shows this page so applicants know where things stand.
export default function Application() {
  return (
    <main id="account-main" className="portal-main portal-application">
      <p className="portal-eyebrow">MakeSB 2027 / Your application</p>
      <h1>Application</h1>
      <p className="portal-closed-banner" role="status">
        <strong>Apps are closed!</strong>
      </p>
      <p className="portal-intro">
        Thanks to everyone who applied. Check back here for decisions. You can
        still update your profile under Profile.
      </p>
    </main>
  );
}
