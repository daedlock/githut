import { expect, test } from "bun:test";
import { editEntry, listEdits, moveEntry, removeEntry } from "./listEdits";

type Row = { id: string; name: string };
let n = 0;
function setup() {
  let saved: Row[] = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ];
  const sent: { after: Row[]; ok: () => void; no: () => void }[] = [];
  const edits = listEdits<Row>({
    key: `list-test:${++n}`,
    read: () => saved,
    save: (after) =>
      new Promise((resolve, reject) =>
        sent.push({
          after,
          ok: () => {
            saved = after;
            resolve();
          },
          no: () => reject(new Error("refused")),
        }),
      ),
    changed: () => {},
  });
  return { edits, sent };
}
const names = (rows: Row[]) => rows.map((r) => r.name);

test("an edit made while another saves is shown, then sent on top of it", async () => {
  const { edits, sent } = setup();
  const first = edits.run(editEntry("a", { name: "A2" }));
  const second = edits.run(editEntry("b", { name: "B2" }));
  expect(names(edits.shown())).toEqual(["A2", "B2"]);
  expect(sent).toHaveLength(1);
  sent[0]!.ok();
  await first;
  await Bun.sleep(0);
  expect(names(sent[1]!.after)).toEqual(["A2", "B2"]);
  sent[1]!.ok();
  await second;
  expect(edits.busy()).toBe(false);
});

test("a refused edit is taken back without the ones after it", async () => {
  const { edits, sent } = setup();
  const first = edits.run(removeEntry("a"));
  const second = edits.run(editEntry("b", { name: "B2" }));
  sent[0]!.no();
  await expect(first).rejects.toThrow("refused");
  await Bun.sleep(0);
  expect(names(sent[1]!.after)).toEqual(["A", "B2"]);
  sent[1]!.ok();
  await second;
  expect(names(edits.shown())).toEqual(["A", "B2"]);
});

test("moves stop at the ends", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
  expect(moveEntry("a", 1)(rows).map((r) => r.id)).toEqual(["b", "a", "c"]);
  expect(moveEntry("a", -1)(rows)).toBe(rows);
  expect(moveEntry("c", 1)(rows)).toBe(rows);
});
