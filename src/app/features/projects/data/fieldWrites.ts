/** Saving a field's options and iterations without losing values (§8). */
import type { QueryClient } from "@tanstack/react-query";
import { applyListEdit } from "../model/merge";
import * as api from "./api";
import type { Field, Iteration, OwnerKind, SelectOption } from "./types";

/** Entries not on GitHub yet carry a local id, which is never sent. */
export const NEW_ID = "new:";
let created = 0;
export const newId = () => `${NEW_ID}${++created}`;
export const isNew = (id: string) => id.startsWith(NEW_ID);
const sentId = (id: string) => (isNew(id) ? {} : { id });

async function currentField(metaKey: readonly unknown[], fieldId: string) {
  const [, , kind, login, number] = metaKey as [string, string, OwnerKind, string, number];
  const meta = await api.fetchProjectMeta(kind, login, number);
  const field = meta.fields.find((f) => f.id === fieldId);
  if (!field) throw new Error("This field was deleted on GitHub.");
  return field;
}

export async function saveOptions(
  qc: QueryClient,
  metaKey: readonly unknown[],
  field: Field,
  after: SelectOption[],
) {
  const live = await currentField(metaKey, field.id);
  const options = applyListEdit(field.options ?? [], after, live.options ?? []);
  await api.updateField(field.id, {
    singleSelectOptions: options.map((o) => ({
      ...sentId(o.id),
      name: o.name,
      color: o.color,
      description: o.description ?? "",
    })),
  });
  await qc.invalidateQueries({ queryKey: metaKey });
}

/** Every iteration of a field, finished ones too, oldest first. */
export const allIterations = (field: Field): Iteration[] =>
  [...(field.configuration?.completedIterations ?? []), ...(field.configuration?.iterations ?? [])]
    .slice()
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

export async function saveIterations(
  qc: QueryClient,
  metaKey: readonly unknown[],
  field: Field,
  after: Iteration[],
) {
  const live = await currentField(metaKey, field.id);
  // Finished iterations go along: leaving them out would clear them from items.
  const iterations = applyListEdit(allIterations(field), after, allIterations(live)).sort((a, b) =>
    a.startDate.localeCompare(b.startDate),
  );
  await api.updateField(field.id, {
    iterationConfiguration: {
      startDate: iterations[0]?.startDate ?? new Date().toISOString().slice(0, 10),
      duration: live.configuration?.duration ?? field.configuration?.duration ?? 14,
      iterations: iterations.map((it) => ({
        ...sentId(it.id),
        title: it.title,
        startDate: it.startDate,
        duration: it.duration,
      })),
    },
  });
  await qc.invalidateQueries({ queryKey: metaKey });
}
