import type { Address } from "../address";
import type { FieldKind, FormField } from "../scan/types";

/**
 * Which field kinds a rule applies to:
 * - `value`: single-line inputs (contact details, links, titles)
 * - `text`: single-line or multi-line text (bio, abstract, ...)
 * - `multiline`: multi-line text only (a list of all links)
 * - `link`: a URL that may also go in a multi-line field (list of past talks)
 * - `choice`: select and radio groups, matched to the closest option
 * - `valueOrChoice`: either a single-line input or a select/radio (t-shirt size)
 */
export type RuleKinds = "value" | "text" | "multiline" | "link" | "choice" | "valueOrChoice";

export interface Rule {
  id: string;
  patterns: RegExp[];
  target: Address;
  kinds: RuleKinds;
  /** Tried when the target has no data or no matching option. */
  fallback?: Address;
}

const KINDS: Record<RuleKinds, ReadonlySet<FieldKind>> = {
  value: new Set(["text", "email", "url", "contenteditable"]),
  text: new Set(["text", "textarea", "contenteditable"]),
  multiline: new Set(["textarea", "contenteditable"]),
  link: new Set(["text", "textarea", "url", "contenteditable"]),
  choice: new Set(["select", "radio"]),
  valueOrChoice: new Set(["text", "textarea", "contenteditable", "select", "radio"]),
};

/**
 * Ordered, first match wins. More specific rules come first: "Role at Company"
 * must hit role before company, "Link to Headshot (... website)" must hit
 * headshot before website, "Video Summary" must hit video before abstract.
 */
export const RULES: Rule[] = [
  { id: "email", patterns: [/\be-?mail\b/i], target: "profile.contact.email", kinds: "value" },
  {
    id: "first-and-last-name",
    patterns: [/\bfirst\s*(&|and|\+|\/)\s*last name\b/i, /\bname and surname\b/i],
    target: "profile.contact.name",
    kinds: "value",
  },
  {
    id: "first-name",
    patterns: [/\bfirst name\b/i, /\bgiven name\b/i],
    target: "profile.contact.first_name",
    kinds: "value",
  },
  {
    id: "last-name",
    patterns: [/\blast name\b/i, /\bsurname\b/i, /\bfamily name\b/i],
    target: "profile.contact.last_name",
    kinds: "value",
  },
  {
    id: "name",
    patterns: [/\bfull name\b/i, /^name\b\W*$/i, /^your name\b/i, /\bspeaker name\b/i],
    target: "profile.contact.name",
    kinds: "value",
  },
  {
    id: "headshot",
    patterns: [/\bhead ?shot\b/i, /\bphoto\b/i, /\bpicture\b/i],
    target: "profile.headshots.default",
    kinds: "value",
  },
  {
    id: "video",
    patterns: [/\bvideo\b/i],
    target: "talk.meta.video",
    kinds: "value",
  },
  {
    id: "past-talks",
    patterns: [
      /\bwhere else\b/i,
      /\b(past|previous|prior|other) (talks|presentations|sessions)\b/i,
      /\btalks you('ve| have) given\b/i,
    ],
    target: "profile.links.talks",
    kinds: "link",
  },
  {
    id: "company-and-role",
    patterns: [/\bcompany\b.*\b(work title|job title|role|position)\b/i],
    target: "profile.contact.company+profile.contact.role",
    kinds: "value",
  },
  {
    id: "role",
    patterns: [
      /\brole\b/i,
      /\b(job|work|professional) title\b/i,
      /\bposition\b/i,
    ],
    target: "profile.contact.role",
    kinds: "value",
  },
  {
    id: "company",
    patterns: [/\bcompany\b/i, /\bemployer\b/i, /\borgani[sz]ation\b/i],
    target: "profile.contact.company",
    kinds: "value",
  },
  {
    id: "location",
    patterns: [/\bcity\b/i, /\blocation\b/i, /\bbased in\b/i, /\bwhere you live\b/i],
    target: "profile.contact.location",
    kinds: "value",
  },
  { id: "country", patterns: [/\bcountry\b/i], target: "profile.contact.country", kinds: "valueOrChoice" },
  {
    id: "diet",
    patterns: [/\bdiet/i, /\ballerg/i, /\bfood restrictions?\b/i],
    target: "profile.contact.diet",
    kinds: "valueOrChoice",
  },
  {
    id: "tshirt",
    patterns: [/\bt-?shirt\b/i, /\bshirt size\b/i, /\bswag size\b/i],
    target: "profile.contact.tshirt",
    kinds: "valueOrChoice",
  },
  { id: "pronouns", patterns: [/\bpronouns?\b/i], target: "profile.contact.pronouns", kinds: "valueOrChoice" },
  { id: "gender", patterns: [/\bgender\b/i], target: "profile.contact.gender", kinds: "valueOrChoice" },
  {
    id: "phone",
    patterns: [/\bphone\b/i, /\bmobile\b/i, /\bwhats ?app\b/i, /\btelegram\b/i],
    target: "profile.contact.phone",
    kinds: "value",
  },
  {
    id: "links",
    patterns: [/^links\b/i, /\bsocial (media |network )?(links|profiles|accounts)\b/i],
    target: "profile.links",
    kinds: "multiline",
  },
  { id: "bluesky", patterns: [/\bbluesky\b/i, /\bbsky\b/i], target: "profile.links.bluesky", kinds: "value" },
  {
    id: "website-combined",
    patterns: [/linkedin\s*\/\s*twitter\s*\/\s*personal/i],
    target: "profile.links.blog",
    kinds: "value",
  },
  { id: "linkedin", patterns: [/\blinkedin\b/i], target: "profile.links.linkedin", kinds: "value" },
  {
    id: "twitter",
    patterns: [/\btwitter\b/i, /\bx\b.*\bhandle\b/i],
    target: "profile.links.twitter",
    kinds: "value",
  },
  { id: "github", patterns: [/\bgithub\b/i], target: "profile.links.github", kinds: "value" },
  {
    id: "website",
    patterns: [/\bwebsite\b/i, /\bblog\b/i, /\bhomepage\b/i],
    target: "profile.links.blog",
    kinds: "value",
  },
  {
    id: "talk-title",
    patterns: [
      /\b(talk|session|presentation|workshop)(\s*\/\s*\w+)? title\b/i,
      /\btitle of (your|the) (talk|session|presentation|workshop)\b/i,
      /^title\b\W*$/i,
    ],
    target: "talk.title",
    kinds: "value",
  },
  {
    id: "bio",
    patterns: [/\bbio\b/i, /\bbiography\b/i, /\babout you(rself)?\b/i, /\bwho are you\b/i],
    target: "profile.bio",
    kinds: "text",
  },
  {
    id: "speaking-history",
    patterns: [/\bspoken before\b/i, /\bspeaking experience\b/i],
    target: "profile.speaking_history",
    kinds: "text",
  },
  {
    id: "credentials",
    patterns: [/\bwhy you\b/i, /\bqualif/i, /\bcredentials\b/i],
    target: "profile.credentials",
    kinds: "text",
  },
  { id: "fun-facts", patterns: [/\bfun fact/i, /\bhobb(y|ies)\b/i], target: "profile.fun_facts", kinds: "text" },
  {
    id: "outline-and-takeaways",
    patterns: [/\b(outline|overview)\b.*\b(take ?aways?|key points)\b/i],
    target: "talk.outline+talk.takeaways",
    kinds: "text",
  },
  {
    id: "pitch",
    patterns: [/\bwhy\b.*\bbenefi/i, /\bwhy\b.*\binterest/i, /\bpitch\b/i, /\bmotivation\b/i],
    target: "talk.pitch",
    kinds: "text",
  },
  {
    id: "abstract",
    patterns: [/\babstract\b/i, /\bdescription\b/i, /\bsummary\b/i],
    target: "talk.abstract",
    kinds: "text",
  },
  {
    id: "outline",
    patterns: [/\boutline\b/i, /\boverview\b/i, /\bstructure\b/i, /\bagenda\b/i],
    target: "talk.outline",
    kinds: "text",
  },
  {
    id: "takeaways",
    patterns: [/\btake ?aways?\b/i, /\blearn\b/i, /\baudience will\b/i],
    target: "talk.takeaways",
    kinds: "text",
  },
  {
    id: "level",
    patterns: [/\blevel\b/i, /\bexperience required\b/i, /\baddressed to\b/i, /\btarget audience\b/i],
    target: "talk.meta.level",
    kinds: "choice",
  },
  {
    id: "format",
    patterns: [
      /\bwhat (are )?you(['’]re| are)? submitting\b/i,
      /\btalk or workshop\b/i,
      /\bsubmission (type|format)\b/i,
      /\b(session|talk|presentation) format\b/i,
      /\btype of (submission|session)\b/i,
      /\bsession type\b/i,
      /^format$/i,
    ],
    target: "talk.meta.format",
    kinds: "choice",
  },
  {
    id: "talk-type",
    patterns: [
      /\b(talk|session|presentation)(\s*\/\s*\w+)? (type|style|category)\b/i,
      /\b(type|style|kind) of talk\b/i,
    ],
    target: "talk.meta.type",
    kinds: "choice",
    fallback: "talk.meta.format",
  },
  {
    id: "language",
    patterns: [/\blanguage\b/i],
    target: "talk.meta.language",
    kinds: "choice",
  },
];

/** Options that name a session format. A "Talk Type" dropdown offering these asks for the format. */
const FORMAT_OPTION = /\b(keynote|workshop|session|talk|lightning|lab|quickie|panel|tutorial)\b/i;

function looksLikeFormatChoice(options: string[] | undefined): boolean {
  return (options ?? []).filter((option) => FORMAT_OPTION.test(option)).length >= 2;
}

export interface RuleMatch {
  rule: Rule;
  /** Which text matched: the label alone, or label plus description. */
  on: "label" | "description";
}

function firstMatch(text: string, kind: FieldKind, rules: Rule[]): Rule | undefined {
  return rules.find(
    (rule) =>
      KINDS[rule.kinds].has(kind) &&
      rule.patterns.some((pattern) => pattern.test(text)),
  );
}

/**
 * Questions about something other than the speaker or the talk, or open-ended
 * notes to the organizers. No rule applies to them.
 */
const NEVER_MATCH = [
  /\bsponsor/i,
  /\bselection committee\b/i,
  /\bfor (the )?organi[sz]ers?\b/i,
  /\binternal use\b/i,
  /\banything else\b/i,
  /\btopic area\b/i,
];

export function matchRule(
  field: Pick<FormField, "label" | "description" | "kind" | "options">,
  rules: Rule[] = RULES,
): RuleMatch | undefined {
  const match = matchByText(field, rules);
  if (match?.rule.id === "talk-type" && looksLikeFormatChoice(field.options)) {
    const format = rules.find((rule) => rule.id === "format");
    if (format) return { ...match, rule: { ...format, fallback: match.rule.target } };
  }
  return match;
}

function matchByText(
  field: Pick<FormField, "label" | "description" | "kind">,
  rules: Rule[],
): RuleMatch | undefined {
  if (NEVER_MATCH.some((pattern) => pattern.test(field.label))) return undefined;
  const byLabel = firstMatch(field.label, field.kind, rules);
  if (byLabel) return { rule: byLabel, on: "label" };
  if (field.description) {
    const byDescription = firstMatch(`${field.label} ${field.description}`, field.kind, rules);
    if (byDescription) return { rule: byDescription, on: "description" };
  }
  return undefined;
}

/**
 * Words that mean the same answer. Checked in order, so the more specific
 * groups (`xl` before `l`) come first. Phrases are matched as whole words.
 */
const SYNONYM_GROUPS = [
  ["beginner", "introductory", "intro", "basic", "novice", "entry"],
  ["intermediate", "medium", "mid"],
  ["deep dive", "in depth"],
  ["advanced", "expert", "deep dive"],
  ["none", "no", "nothing", "n a", "na", "not applicable", "no restrictions"],
  ["talk", "session", "presentation", "conference", "breakout", "regular talk"],
  ["united states", "united states of america", "usa", "us", "u s", "u s a"],
  ["united kingdom", "uk", "u k", "great britain"],
  ["xxxl", "3xl", "3x"],
  ["xxl", "2xl", "2x"],
  ["xl", "extra large", "x large"],
  ["xs", "extra small", "x small"],
  ["s", "small"],
  ["m", "medium"],
  ["l", "large"],
];

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Like normalize, but drops parenthesized notes such as "(35 min.)". */
function normalizeOption(text: string): string {
  return normalize(text.replace(/\([^)]*\)/g, " "));
}

function hasPhrase(text: string, phrase: string): boolean {
  return ` ${text} `.includes(` ${phrase} `);
}

/**
 * Words that make an option a different thing from the plain value: a
 * "Lightning talk" is not a "Talk". Partial matches skip options that add one.
 */
const QUALIFIERS = ["lightning", "mini", "short", "quick", "remote", "virtual", "panel"];

function addsQualifier(option: string, target: string): boolean {
  return QUALIFIERS.some((word) => hasPhrase(option, word) && !hasPhrase(target, word));
}

/** Picks the option closest to a value, or undefined if nothing is close. */
export function closestOption(value: string, options: string[]): string | undefined {
  const target = normalize(value);
  if (!target) return undefined;
  const normalized = options.map(normalizeOption);
  const exact = normalized.indexOf(target);
  if (exact !== -1) return options[exact];
  const partial = (option: string) => option !== "" && !addsQualifier(option, target);

  const groups = SYNONYM_GROUPS.filter((words) => words.some((word) => hasPhrase(target, word)));
  for (const group of groups) {
    const exactSynonym = normalized.findIndex((option) => group.includes(option));
    if (exactSynonym !== -1) return options[exactSynonym];
    const index = normalized.findIndex(
      (option) => partial(option) && group.some((word) => hasPhrase(option, word)),
    );
    if (index !== -1) return options[index];
  }

  const containing = normalized.findIndex(
    (option) => partial(option) && (hasPhrase(option, target) || hasPhrase(target, option)),
  );
  if (containing !== -1) return options[containing];

  const words = new Set(target.split(" "));
  let best: { index: number; score: number } | undefined;
  normalized.forEach((option, index) => {
    if (!partial(option)) return;
    const score = option.split(" ").filter((word) => words.has(word)).length;
    if (score > 0 && (!best || score > best.score)) best = { index, score };
  });
  return best ? options[best.index] : undefined;
}

const YES_NO = new Set(["yes", "no"]);

export function isYesNo(field: Pick<FormField, "options">): boolean {
  const options = field.options?.map(normalize) ?? [];
  return options.length > 0 && options.length <= 3 && options.every((o) => YES_NO.has(o) || o === "maybe");
}
