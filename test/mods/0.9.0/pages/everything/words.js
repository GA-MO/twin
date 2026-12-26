const count = (name, list) => `${name}: ${list.length}`;

export const words = ({ todo, jobs, projects, notes, meetings, growth, decisions, days, news, packages, disk, repeats, inbox, about, update, sources, ...rest }) => [
  ...Object.entries({ todo, jobs, projects, notes, meetings, decisions, days, news, packages, repeats, inbox }).map(([name, list]) => count(name, list)),
  count("weeks", growth.weeks),
  count("lessons", growth.lessons),
  `disk: ${disk ? disk.free : "not measured"}`,
  `about: ${about.name}, ${about.look.name}`,
  `update: ${update.version}`,
  `collector: ${rest["collector:notes"]?.title ?? "none"}`,
  ...Object.entries(sources).map(([name, { value, at, failed }]) => `${name}: ${JSON.stringify(value)} ${at === null ? "never" : "worked"} ${failed ? `${failed.why} since ${typeof failed.since}` : ""}`),
];
