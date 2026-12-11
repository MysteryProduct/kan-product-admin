/** Text may mark a screen label with **double asterisks**; nothing else is formatted. */
export interface ManualImage {
  /** A file under `public/`, e.g. "/manual/sale-order-create-1.png". Test data only. */
  src: string;
  alt: string;
  width: number;
  height: number;
}

export interface ManualStep {
  text: string;
  image?: ManualImage;
}

export interface ManualArticle {
  id: string;
  title: string;
  /** The guide page (`guides.ts`) it belongs to, or "overview" for everyone signed in. */
  page: string;
  /** Other guide pages whose panel also lists it. */
  alsoOn?: string[];
  kind: 'task' | 'knowledge';
  /** What must exist first; `article` links to how to create it. */
  requires?: { text: string; article?: string }[];
  /** Opening text of an article that explains rather than instructs. */
  intro?: string;
  steps?: ManualStep[];
  result?: string;
  fields?: { name: string; need: string; detail: string }[];
  /** Messages the screen may show, and what to do. */
  problems?: { message: string; fix: string }[];
  /** The article to read after this one. */
  next?: string;
}
