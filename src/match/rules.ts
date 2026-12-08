import type { Address } from "../address";
import type { FieldKind, FormField } from "../scan/types";

/**
 * Which field kinds a rule applies to:
 * - `value`: single-line inputs (contact details, links, titles)
 * - `text`: single-line or multi-line text (bio, abstract, ...)
 * - `link`: a URL that may also go in a multi-line field (list of past talks)
 * - `choice`: select and radio groups, matched to the closest option
 */
export type RuleKinds = "value" | "text" | "link" | "choice";

export interface Rule {
  id: string;
  patterns: RegExp[];
  target: Address;
  kinds: RuleKinds;
}

const KINDS: Record<RuleKinds, ReadonlySet<FieldKind>> = {
  value: new Set(["text", "email", "url", "contenteditable"]),
  text: new Set(["text", "textarea", "contenteditable"]),
  link: new Set(["text", "textarea", "url", "contenteditable"]),
  choice: new Set(["select", "radio"]),
};

/**
 * Ordered, first match wins. More specific rules come first: "Role at Company"
 * must hit role before company, "Link to Headshot (... website)" must hit
 * headshot before website, "Video Summary" must hit video before abstract.
 */
export const RULES: Rule[] = [
  { id: "email", patterns: [/\be-?mail\b/i], target: "profile.contact.email", kinds: "value" },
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
    id: "role",
    patterns: [/\brole\b/i, /\bjob title\b/i, /\bposition\b/i],
    target: "profile.contact.role",
    kinds: "value",
  },
  {
    id: "company",
    patterns: [/\bcompany\b/i, /\bemployer\b/i, /\borgani[sz]ation\b/i],
    target: "profile.contact.company",
    kinds: "value",
  },
  { id: "country", patterns: [/\bcountry\b/i], target: "profile.contact.country", kinds: "value" },
  {
    id: "location",
    patterns: [/\bcity\b/i, /\blocation\b/i, /\bbased in\b/i],
    target: "profile.contact.location",
    kinds: "value",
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
    patterns: [/\btalk title\b/i, /\bsession title\b/i, /\btitle of (your|the) (talk|session)\b/i, /^title\b\W*$/i],
    target: "talk.title",
    kinds: "value",
  },
  { id: "bio", patterns: [/\bbio\b/i, /\bbiography\b/i, /\babout you\b/i], target: "profile.bio", kinds: "text" },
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
    patterns: [/\blevel\b/i, /\bexperience required\b/i],
    target: "talk.meta.level",
    kinds: "choice",
  },
];

export interface RuleMatch {
  rule: Rule;
  /** Which text matched: the label alone, or label plus description. */
  on: "label" | "description";
}

function firstMatch(text: string, kind: FieldKind, rules: Rule[]): Rule | undefined {
  return rules.find(
    (rule) => KINDS[rule.kinds].has(kind) && rule.patterns.some((pattern) => pattern.test(text)),
  );
}

export function matchRule(
  field: Pick<FormField, "label" | "description" | "kind">,
  rules: Rule[] = RULES,
): RuleMatch | undefined {
  const byLabel = firstMatch(field.label, field.kind, rules);
  if (byLabel) return { rule: byLabel, on: "label" };
  if (field.description) {
    const byDescription = firstMatch(`${field.label} ${field.description}`, field.kind, rules);
    if (byDescription) return { rule: byDescription, on: "description" };
  }
  return undefined;
}

const LEVEL_WORDS = [
  ["beginner", "introductory", "intro", "basic", "novice", "entry"],
  ["intermediate", "medium", "mid"],
  ["advanced", "expert", "deep dive", "deep-dive"],
];

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Picks the option closest to a value, or undefined if nothing is close. */
export function closestOption(value: string, options: string[]): string | undefined {
  const target = normalize(value);
  if (!target) return undefined;
  const normalized = options.map(normalize);
  const exact = normalized.indexOf(target);
  if (exact !== -1) return options[exact];
  const containing = normalized.findIndex((option) => option.includes(target) || target.includes(option));
  if (containing !== -1 && normalized[containing]) return options[containing];

  const levelGroup = LEVEL_WORDS.findIndex((words) => words.some((word) => target.includes(word)));
  if (levelGroup !== -1) {
    const index = normalized.findIndex((option) =>
      LEVEL_WORDS[levelGroup]!.some((word) => option.includes(word)),
    );
    if (index !== -1) return options[index];
  }

  const words = new Set(target.split(" "));
  let best: { index: number; score: number } | undefined;
  normalized.forEach((option, index) => {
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
