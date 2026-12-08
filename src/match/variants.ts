import { defaultVariant } from "../address";
import type { LoadedTextField, LoadedVariant } from "../load";
import type { Person } from "../schema";
import type { FormField } from "../scan/types";

export interface VariantChoice {
  variant: LoadedVariant;
  reason: string;
  flags: string[];
}

type Measure = "chars" | "words" | "sentences";

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const NUMBER = String.raw`(\d+|one|two|three|four|five|six|seven|eight|nine|ten)`;
const UNIT = String.raw`(char(?:acter)?s?|words?|sentences?)`;

function toNumber(text: string): number {
  return NUMBER_WORDS[text.toLowerCase()] ?? Number(text);
}

function toMeasure(unit: string): Measure {
  const lower = unit.toLowerCase();
  if (lower.startsWith("char")) return "chars";
  if (lower.startsWith("word")) return "words";
  return "sentences";
}

export interface LengthHint {
  measure: Measure;
  min?: number;
  max: number;
}

/** "3 - 5 sentences", "1-2 sentences", "100 words", "one sentence", "500 characters". */
export function parseLengthHint(text: string): LengthHint | undefined {
  const range = new RegExp(String.raw`\b${NUMBER}\s*(?:-|–|—|to)\s*${NUMBER}\s*${UNIT}\b`, "i").exec(text);
  if (range) {
    return { measure: toMeasure(range[3]!), min: toNumber(range[1]!), max: toNumber(range[2]!) };
  }
  const single = new RegExp(String.raw`\b${NUMBER}\s*${UNIT}\b`, "i").exec(text);
  if (single) return { measure: toMeasure(single[2]!), max: toNumber(single[1]!) };
  return undefined;
}

export function parsePerson(text: string): Person | undefined {
  if (/\bthird[- ]person\b/i.test(text)) return "third";
  if (/\bfirst[- ]person\b/i.test(text)) return "first";
  return undefined;
}

const longest = (variants: LoadedVariant[]) =>
  variants.reduce((best, v) => (v.stats.chars > best.stats.chars ? v : best));
const shortest = (variants: LoadedVariant[]) =>
  variants.reduce((best, v) => (v.stats.chars < best.stats.chars ? v : best));

function preferDefault(variants: LoadedVariant[], fallback: (vs: LoadedVariant[]) => LoadedVariant) {
  return variants.find((v) => v.isDefault) ?? fallback(variants);
}

/**
 * Order: person filter, then maxLength (longest that fits), then a length
 * hint in the label (longest within a limit, closest to a range), then
 * "short"/"brief" (shortest), else the default variant.
 */
export function chooseVariant(
  field: Pick<FormField, "label" | "description" | "maxLength">,
  textField: LoadedTextField,
): VariantChoice {
  const hintText = `${field.label} ${field.description ?? ""}`;
  const flags: string[] = [];
  let candidates = textField.variants;
  const reasons: string[] = [];

  const person = parsePerson(hintText);
  if (person) {
    const matching = candidates.filter((v) => v.person === person);
    if (matching.length) {
      candidates = matching;
      reasons.push(`${person} person`);
    } else {
      flags.push(`Asks for ${person} person; no variant is marked ${person} person`);
    }
  }

  if (field.maxLength) {
    const max = field.maxLength;
    const fits = candidates.filter((v) => v.stats.chars <= max);
    if (fits.length) {
      return { variant: longest(fits), reason: [...reasons, `longest within ${max} chars`].join(", "), flags };
    }
    const variant = shortest(candidates);
    flags.push(`Every variant is over ${max} characters; shortest is ${variant.stats.chars}`);
    return { variant, reason: [...reasons, "shortest; none fit"].join(", "), flags };
  }

  const hint = parseLengthHint(hintText);
  if (hint) {
    const size = (v: LoadedVariant) => v.stats[hint.measure];
    const min = hint.min ?? 0;
    const inRange = candidates.filter((v) => size(v) >= min && size(v) <= hint.max);
    if (inRange.length) {
      const variant = hint.min !== undefined ? preferDefault(inRange, longest) : longest(inRange);
      return {
        variant,
        reason: [...reasons, `${hint.min !== undefined ? `${min}-` : "up to "}${hint.max} ${hint.measure}`].join(", "),
        flags,
      };
    }
    const distance = (v: LoadedVariant) =>
      size(v) < min ? min - size(v) : size(v) > hint.max ? size(v) - hint.max : 0;
    const variant = candidates.reduce((best, v) => (distance(v) < distance(best) ? v : best));
    flags.push(
      `No variant is ${hint.min !== undefined ? `${min}-${hint.max}` : `at most ${hint.max}`} ${hint.measure}; closest has ${size(variant)}`,
    );
    return { variant, reason: [...reasons, `closest to ${hint.measure} hint`].join(", "), flags };
  }

  if (/\b(short|brief)\b/i.test(hintText)) {
    return { variant: shortest(candidates), reason: [...reasons, "shortest (label says short)"].join(", "), flags };
  }

  const variant = candidates.includes(defaultVariant(textField))
    ? defaultVariant(textField)
    : preferDefault(candidates, (vs) => vs[0]!);
  return { variant, reason: [...reasons, "default"].join(", "), flags };
}
