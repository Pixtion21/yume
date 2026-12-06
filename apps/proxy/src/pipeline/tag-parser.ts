/**
 * Streaming parser for the persona's inline control tags.
 *
 *   <expr:smile>   -> avatar expression event
 *   <pause:short>  -> a breath/pause in speech (short | long)
 *   <ear:right>    -> whisper into one ear (left | right) or both, sent as expression "ear_right"
 *
 * Tags can be split across LLM deltas, so a partial "<..." is held until it
 * closes. Any other tag-like text ("<b>", "</i>") is dropped so it is never
 * spoken; a "<" that never closes within MAX_TAG_LEN is passed through as text.
 */
export type ParsedEvent =
  | { type: "text"; text: string }
  | { type: "expression"; name: string }
  | { type: "pause"; length: "short" | "long" };

const MAX_TAG_LEN = 32;
const CONTROL_TAG = /^<(expr|pause|ear):([a-z_]{1,24})>$/;
const ANY_TAG = /^<\/?[a-z][^<>]*>$/i;
/** "<", "<ex", "<expr:", "<pause:lo", "<ear:ri" ... */
const PARTIAL_CONTROL_TAG = /^<(?:e(?:x(?:p(?:r)?)?|a(?:r)?)?|p(?:a(?:u(?:s(?:e)?)?)?)?)?(?:(?<=expr|pause|ear):[a-z_]*)?$/;

export class TagParser {
  private pending = "";

  feed(delta: string): ParsedEvent[] {
    const out: ParsedEvent[] = [];
    let text = "";
    const flushText = () => {
      if (text) out.push({ type: "text", text });
      text = "";
    };

    for (const ch of delta) {
      if (!this.pending) {
        if (ch === "<") this.pending = "<";
        else text += ch;
        continue;
      }
      if (ch === "<") {
        // An unclosed "<" followed by another one: the first was literal.
        text += this.pending;
        this.pending = "<";
        continue;
      }
      this.pending += ch;
      if (ch === ">") {
        const tag = this.pending;
        this.pending = "";
        const event = parseTag(tag);
        if (event) {
          flushText();
          out.push(event);
        } else if (!ANY_TAG.test(tag)) {
          text += tag; // e.g. "<3 you>" style text, not markup
        }
      } else if (this.pending.length > MAX_TAG_LEN) {
        text += this.pending;
        this.pending = "";
      }
    }
    flushText();
    return out;
  }

  /**
   * End of stream: drop an unclosed partial *control* tag (truncated "<expr:sle"),
   * but return any other unclosed "<..." (e.g. "<3 you") as text.
   */
  end(): ParsedEvent[] {
    const pending = this.pending;
    this.pending = "";
    if (!pending || PARTIAL_CONTROL_TAG.test(pending)) return [];
    return [{ type: "text", text: pending }];
  }
}

function parseTag(tag: string): ParsedEvent | null {
  const m = CONTROL_TAG.exec(tag);
  if (!m) return null;
  const [, kind, value] = m;
  if (kind === "expr") return { type: "expression", name: value! };
  if (kind === "ear") return value === "left" || value === "right" || value === "both" ? { type: "expression", name: `ear_${value}` } : null;
  if (value === "short" || value === "long") return { type: "pause", length: value };
  return null;
}
