export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const ENTITY_MAP: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Decodes standard named and numeric XML entities. */
export function decodeXmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, code: string) => {
    if (code.startsWith("#x") || code.startsWith("#X")) {
      const value = Number.parseInt(code.slice(2), 16);
      return Number.isFinite(value) ? String.fromCodePoint(value) : match;
    }
    if (code.startsWith("#")) {
      const value = Number.parseInt(code.slice(1), 10);
      return Number.isFinite(value) ? String.fromCodePoint(value) : match;
    }
    return ENTITY_MAP[code] ?? match;
  });
}

export function stripXmlNamespace(name: string): string {
  const idx = name.indexOf(":");
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    const key = match[1];
    const value = match[2] ?? match[3] ?? "";
    if (key) {
      attrs[key] = decodeXmlEntities(value);
    }
  }
  return attrs;
}

/**
 * Lightweight pure-TS XML parser for OOXML documents (`.pptx` and `.docx`).
 * Runs identically in browser and Node/Vitest without DOM globals.
 */
export function parseXml(xml: string): XmlNode | null {
  const cleaned = xml
    .replace(/^\uFEFF/, "")
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, cdata: string) =>
      cdata.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    );

  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  const tokenRegex = /<(\/?)([^\s>/]+)([^>]*?)(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(cleaned)) !== null) {
    const [, closingSlash, tagName, rawAttrs, selfClosing, textChunk] = match;

    if (textChunk !== undefined) {
      const current = stack[stack.length - 1];
      if (current) {
        current.text += decodeXmlEntities(textChunk);
      }
      continue;
    }

    if (!tagName) continue;

    if (closingSlash === "/") {
      const top = stack[stack.length - 1];
      if (top && top.name === tagName) {
        stack.pop();
      } else {
        // Recover gracefully if a tag is mismatched
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i]?.name === tagName) {
            stack.length = i;
            break;
          }
        }
      }
      continue;
    }

    const node: XmlNode = {
      name: tagName,
      attrs: rawAttrs ? parseAttributes(rawAttrs) : {},
      children: [],
      text: "",
    };

    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(node);
    } else if (!root) {
      root = node;
    }

    if (selfClosing !== "/") {
      stack.push(node);
    }
  }

  return root;
}

export function findChild(node: XmlNode, localName: string): XmlNode | undefined {
  return node.children.find((child) => stripXmlNamespace(child.name) === localName);
}

export function findChildren(node: XmlNode, localName: string): XmlNode[] {
  return node.children.filter((child) => stripXmlNamespace(child.name) === localName);
}

export function findDescendants(node: XmlNode, localName: string): XmlNode[] {
  const results: XmlNode[] = [];
  const queue: XmlNode[] = [...node.children];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (stripXmlNamespace(current.name) === localName) {
      results.push(current);
    }
    if (current.children.length > 0) {
      queue.unshift(...current.children);
    }
  }
  return results;
}

export function collectText(node: XmlNode): string {
  // Preserve exact whitespace on leaf nodes (e.g. <w:t xml:space="preserve">),
  // while ignoring indentation whitespace on container nodes.
  let out =
    node.children.length === 0 || node.text.trim().length > 0 ? node.text : "";
  for (const child of node.children) {
    out += collectText(child);
  }
  return out;
}
