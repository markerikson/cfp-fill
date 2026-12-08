export type FieldKind =
  | "text"
  | "textarea"
  | "email"
  | "url"
  | "select"
  | "radio"
  | "checkbox"
  | "date"
  | "file"
  | "contenteditable";

export interface FormField {
  /** "f3"; the element carries `data-cfp-ref="f3"`. Unique within one frame. */
  ref: string;
  label: string;
  description?: string;
  kind: FieldKind;
  options?: string[];
  /** A custom dropdown that renders its options only when opened. Fill picks the closest option then. */
  lazyOptions?: boolean;
  required: boolean;
  maxLength?: number;
  currentValue?: string;
}

export interface FrameScan {
  url: string;
  formType: "google-forms" | "generic";
  title: string;
  fields: FormField[];
  /** Cross-origin iframes the scan could not read. */
  unreachableFrames: string[];
}

export const REF_ATTR = "data-cfp-ref";

export const TEXT_KINDS: ReadonlySet<FieldKind> = new Set([
  "text",
  "textarea",
  "email",
  "url",
  "contenteditable",
]);

export const CHOICE_KINDS: ReadonlySet<FieldKind> = new Set(["select", "radio", "checkbox"]);
