import { DecoratorNode } from 'lexical';

/** The formats a mention can take from the toolbar (it is one unit: no inline code inside it). */
export type MentionFormat = 'bold' | 'italic' | 'strikethrough';
const MENTION_FORMATS: Array<MentionFormat> = ['bold', 'italic', 'strikethrough'];

export class MentionNode extends DecoratorNode<JSX.Element> {
  __id: string;
  __display: string;
  __format: Array<MentionFormat>;

  getId(): string {
    return this.__id;
  }

  getDisplay(): string {
    return this.__display;
  }

  static getType() {
    return 'mention';
  }

  static clone(node: MentionNode) {
    return new MentionNode(node.__id, node.__display, node.__key, [...node.__format]);
  }

  constructor(id: string, display: string, key?: string, format: Array<MentionFormat> = []) {
    super(key);
    this.__id = id;
    this.__display = display;
    this.__format = format;
  }

  // the mention's text ("@name"): it is copied with a selection that takes it in, and a box with only
  // a mention in it counts as typed (the message itself sends the mention, see serializeNode)
  getTextContent(): string {
    return `@${this.__display}`;
  }

  isInline(): boolean {
    return true;
  }

  /** Bold / italic / strikethrough picked with the mention selected (like Slack). */
  getFormats(): Array<MentionFormat> {
    return this.getLatest().__format;
  }

  hasFormat(format: string): boolean {
    return (this.getLatest().__format as Array<string>).includes(format);
  }

  setFormat(format: MentionFormat, on: boolean) {
    const writable = this.getWritable();
    const others = writable.__format.filter(f => f !== format);
    writable.__format = MENTION_FORMATS.filter(f => others.includes(f) || (on && f === format));
  }

  createDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'mention-node';
    span.textContent = `@${this.__display}`;
    if (this.__format.includes('bold')) {
      span.style.fontWeight = '700';
    }
    if (this.__format.includes('italic')) {
      span.style.fontStyle = 'italic';
    }
    if (this.__format.includes('strikethrough')) {
      span.style.textDecoration = 'line-through';
    }
    return span;
  }

  updateDOM(prevNode: MentionNode): boolean {
    return prevNode.__format.join() !== this.__format.join();
  }

  exportJSON() {
    return {
      type: 'mention',
      id: this.__id,
      display: this.__display,
      format: this.__format,
      version: 1,
    };
  }

  static importJSON(serializedNode: any) {
    const format = Array.isArray(serializedNode.format)
      ? serializedNode.format.filter((f: string) => (MENTION_FORMATS as Array<string>).includes(f))
      : [];
    return new MentionNode(serializedNode.id, serializedNode.display, undefined, format);
  }
}
