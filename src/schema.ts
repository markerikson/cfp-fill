export type Person = "first" | "third";

export interface Variant {
  /** "Long", "Short", "Full", "default". Addressed as `#long`. */
  name: string;
  /** When no variant sets this, the first variant is the default. */
  isDefault?: boolean;
  person?: Person;
  /** Plain text as it should be filled. */
  text: string;
  /** Original Markdown, if the producer has it. */
  markdown?: string;
}

export interface TextField {
  label?: string;
  variants: Variant[];
}

export interface SourceInfo {
  id?: string;
  title?: string;
  updatedAt?: string;
}

export interface Profile {
  source?: SourceInfo;
  /** Well-known keys: name, email, company, role, location, country, pronouns, gender, phone, diet, tshirt. */
  contact: Record<string, string>;
  /** Name -> URL. The first entry is the default headshot. */
  headshots: Record<string, string>;
  /** Well-known keys: bluesky, twitter, github, blog, linkedin, talks. */
  links: Record<string, string>;
  /** Well-known keys: bio, speaking_history, credentials, fun_facts. */
  fields: Record<string, TextField>;
}

export interface Talk {
  source?: SourceInfo;
  id: string;
  /** Defaults to "active". */
  status?: "active" | "retired";
  title: string;
  /** Well-known keys: level, format (Talk, Workshop, ...), type (Deep dive, Case study, ...), language, video. */
  meta: Record<string, string>;
  /** Well-known keys: abstract, outline, takeaways, pitch. */
  fields: Record<string, TextField>;
}

export interface CfpData {
  schemaVersion: 1;
  generatedAt: string;
  profile: Profile;
  talks: Talk[];
}
