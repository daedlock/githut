type PaginatedResponse = { data: unknown; headers: { link?: string } };

/** GitHub's Link header names a next page only while there is one. */
export function hasNextPage(link: string | undefined): boolean {
  return typeof link === "string" && /rel="next"/.test(link);
}

/** The page number of `rel="last"`: with per_page=1, the total count. */
export function lastPage(link: string | undefined): number | null {
  const url = /<([^>]+)>;\s*rel="last"/.exec(link ?? "")?.[1];
  const page = Number(url && new URL(url).searchParams.get("page"));
  return page > 0 ? page : null;
}

/**
 * Every page of a REST listing, in order. Use it wherever a missing row would
 * be a wrong answer (comments, labels, branches); page through long lists on
 * demand instead.
 */
export async function fetchAllPages<T>(
  fetchPage: (page: number) => Promise<PaginatedResponse>,
  parsePage: (data: unknown) => T[],
): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; ; page++) {
    const res = await fetchPage(page);
    out.push(...parsePage(res.data));
    if (!hasNextPage(res.headers.link)) return out;
  }
}
