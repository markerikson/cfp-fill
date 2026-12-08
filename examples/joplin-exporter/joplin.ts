export const DEFAULT_JOPLIN_URL = "http://127.0.0.1:41184";

export interface JoplinNote {
  id: string;
  title: string;
  body: string;
  updated_time: number;
}

interface Page<T> {
  items: T[];
  has_more: boolean;
}

interface JoplinTag {
  id: string;
  title: string;
}

export class JoplinError extends Error {}

export class JoplinClient {
  constructor(
    private token: string,
    private baseUrl: string = DEFAULT_JOPLIN_URL,
  ) {}

  async ping(): Promise<void> {
    let text: string;
    try {
      const res = await fetch(`${this.baseUrl}/ping`);
      text = await res.text();
    } catch {
      throw new JoplinError(
        `Can't reach Joplin at ${this.baseUrl}. Start Joplin and enable Options → Web Clipper → "Enable Web Clipper Service".`,
      );
    }
    if (text !== "JoplinClipperServer") {
      throw new JoplinError(`Unexpected /ping response from ${this.baseUrl}: ${text.slice(0, 100)}`);
    }
  }

  private async get<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    url.searchParams.set("token", this.token);
    const res = await fetch(url);
    if (res.status === 403) {
      throw new JoplinError(
        "Joplin rejected the token (403). Copy the token from Joplin Options → Web Clipper → Advanced options into .env as JOPLIN_TOKEN.",
      );
    }
    if (!res.ok) {
      throw new JoplinError(`GET ${path} failed: ${res.status} ${await res.text()}`);
    }
    return (await res.json()) as T;
  }

  private async getAll<T>(path: string, params: Record<string, string | number> = {}): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; ; page++) {
      const result = await this.get<Page<T>>(path, { ...params, page, limit: 100 });
      items.push(...result.items);
      if (!result.has_more) return items;
    }
  }

  async findTag(title: string): Promise<JoplinTag | undefined> {
    const tags = await this.getAll<JoplinTag>("/tags", { fields: "id,title" });
    const wanted = title.toLowerCase();
    return tags.find((tag) => tag.title.toLowerCase() === wanted);
  }

  async notesByTag(title: string): Promise<JoplinNote[]> {
    const tag = await this.findTag(title);
    if (!tag) return [];
    const stubs = await this.getAll<{ id: string }>(`/tags/${tag.id}/notes`, { fields: "id" });
    return Promise.all(
      stubs.map((stub) =>
        this.get<JoplinNote>(`/notes/${stub.id}`, { fields: "id,title,body,updated_time" }),
      ),
    );
  }
}
