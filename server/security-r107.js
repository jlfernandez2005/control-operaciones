// Session checks shared by authentication and regression tests. No secrets or IO.
export function sessionTimeValid(session, now) {
  if (!session || !Number.isSafeInteger(now)) return false;
  const created=Number(session.created), seen=Number(session.seen), expires=Number(session.expires);
  return [created,seen,expires].every(Number.isSafeInteger) && created>0 && created<=seen && seen<=now && expires>now && seen>now-30*60_000 && expires>=seen;
}
export function mfaSessionValid(enrollment, session) {
  // A verified session is valid only while its enrollment remains enabled.
  const flag=Number(session?.mfa);
  if (!session || session.mfa==null || ![0,1].includes(flag)) return false;
  if (enrollment && (enrollment.enabled==null || ![0,1].includes(Number(enrollment.enabled)))) return false;
  return (Number(enrollment?.enabled)===1)===(flag===1);
}
export function needsUserStepUp(user, now=Date.now()) {
  // Preserve onboarding for admins without MFA. Once enrolled, require step-up.
  return Boolean(user?.mfa) && !(Number.isSafeInteger(user.payrollUntil) && user.payrollUntil>now);
}
export function validAccessChange(id, change) {
  return Number.isSafeInteger(id)&&id>0&&Boolean(change)&&typeof change.read==='boolean'&&typeof change.write==='boolean'&&(!change.write||change.read);
}
