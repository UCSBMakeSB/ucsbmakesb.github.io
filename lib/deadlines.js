export const DEADLINE_WAVE_FIELDS =
  "wave_id,waitlist_deadline,admission_acceptance_deadline";

export async function getLatestDeadlineWave(supabase) {
  return supabase
    .from("deadlines")
    .select(DEADLINE_WAVE_FIELDS)
    .order("wave_id", { ascending: false })
    .limit(1)
    .maybeSingle();
}

export async function getDeadlineWave(supabase, waveId) {
  return supabase
    .from("deadlines")
    .select(DEADLINE_WAVE_FIELDS)
    .eq("wave_id", waveId)
    .maybeSingle();
}

export function deadlineHasPassed(deadline, now = Date.now()) {
  if (deadline == null) return false;

  const timestamp = Date.parse(deadline);
  if (!Number.isFinite(timestamp)) {
    throw new Error("The configured deadline is invalid.");
  }
  return now > timestamp;
}
