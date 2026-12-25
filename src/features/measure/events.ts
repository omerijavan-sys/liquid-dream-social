/** Names of the events the app logs for the features it has shipped, grouped for the admin report. */
export const EVENT_GROUPS: { group: string; events: [string, string][] }[] = [
  { group: "Creators", events: [
    ["earnings_view", "Opened Earnings"], ["insights_view", "Opened Insights"], ["verify_request_sent", "Sent a verification request"],
  ] },
  { group: "Safety", events: [
    ["mfa_enabled", "Turned on two-step login"], ["recovery_codes_made", "Made recovery codes"], ["appeal_sent", "Sent an appeal"], ["tag_approval_on", "Turned on tag approval"],
  ] },
  { group: "Growth", events: [
    ["notif_muted", "Muted a kind of alert"], ["quiet_hours_on", "Turned on quiet hours"], ["find_friends_on", "Became findable by contacts"],
    ["find_friends_search", "Searched contacts"], ["share_native_find_friends", "Invited from Find friends"],
  ] },
  { group: "Languages", events: [
    ["app_language_set", "Changed the app language"], ["video_language_set", "Chose a video voice language"], ["video_dub_play", "Played a video in their language"],
  ] },
  { group: "Onboarding", events: [
    ["onboarding_start", "Started onboarding"], ["onboarding_follow_all", "Followed suggestions"], ["onboarding_first_drop", "Posted a first Drop"], ["onboarding_done", "Finished onboarding"], ["onboarding_skip", "Skipped onboarding"],
  ] },
];
export const EVENT_LABEL: Record<string, string> = Object.fromEntries(EVENT_GROUPS.flatMap(g => g.events));
export const KNOWN_EVENTS = Object.keys(EVENT_LABEL);

type Usage = { name: string; events: number; users: number; last_at: string };
export type Row = Usage & { label: string };
/** The report rows, in groups. Events with no label go under "Other". Known events with no activity still show as zero. */
export const groupUsage = (usage: Usage[]): { group: string; rows: Row[] }[] => {
  const by = new Map(usage.map(u => [u.name, u]));
  const out = EVENT_GROUPS.map(g => ({
    group: g.group,
    rows: g.events.map(([name, label]) => ({ ...(by.get(name) ?? { name, events: 0, users: 0, last_at: "" }), label })),
  }));
  const other = usage.filter(u => !(u.name in EVENT_LABEL)).map(u => ({ ...u, label: u.name }));
  if (other.length) out.push({ group: "Other", rows: other });
  return out;
};
