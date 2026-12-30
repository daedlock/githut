import { expect, test } from "bun:test";
import { fetchAllPages, lastPage } from "./paginate";

const link = (next: number, last: number) =>
  `<https://api.github.com/x?per_page=1&page=${next}>; rel="next", <https://api.github.com/x?per_page=1&page=${last}>; rel="last"`;

test("reads every page and stops without a next link", async () => {
  const pages = [[1, 2], [3], [4]];
  const asked: number[] = [];
  const all = await fetchAllPages(
    async (page) => {
      asked.push(page);
      return { data: pages[page - 1], headers: page < 3 ? { link: link(page + 1, 3) } : {} };
    },
    (data) => data as number[],
  );
  expect(all).toEqual([1, 2, 3, 4]);
  expect(asked).toEqual([1, 2, 3]);
});

test("the last page is a count when pages hold one row", () => {
  expect(lastPage(link(2, 86))).toBe(86);
  expect(lastPage(undefined)).toBeNull();
});
