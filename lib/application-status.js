// Applications are closed. Applicants can still edit their profile, but not the
// eight application questions. Flip this to true to reopen question editing
// (the API check in app/api/application/route.js follows it).
export const APPLICATIONS_OPEN = false;

export const APPLICATIONS_CLOSED_MESSAGE =
  "Applications are closed, so application answers can no longer be changed.";
