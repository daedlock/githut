import { useId } from "react";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { Checkbox } from "@/app/components/ui/checkbox";
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group";
import { Textarea } from "@/app/components/ui/textarea";
import type { FormField, FormValues } from "@/app/features/issues/templates";
import { cn } from "@/app/lib/cn";

/** An issue form's fields, from the repository's YAML. */
export function IssueFormFields({
  owner,
  repo,
  fields,
  values,
  errors,
  onChange,
}: {
  owner: string;
  repo: string;
  fields: readonly FormField[];
  values: FormValues;
  errors: Record<string, string>;
  onChange: (id: string, value: string | string[]) => void;
}) {
  return fields.map((field) =>
    field.type === "markdown" ? (
      <Prose key={field.id} owner={owner} repo={repo}>
        {field.value}
      </Prose>
    ) : (
      <FormQuestion
        key={field.id}
        owner={owner}
        repo={repo}
        field={field}
        value={values[field.id]}
        error={errors[field.id]}
        onChange={(value) => onChange(field.id, value)}
      />
    ),
  );
}

function Prose({ owner, repo, children }: { owner: string; repo: string; children: string }) {
  return (
    <div className="readme-prose max-w-none text-ui! text-muted-foreground!">
      <GithubMarkdown repoContext={{ owner, repo }}>{children}</GithubMarkdown>
    </div>
  );
}

export const Required = () => (
  <>
    <span aria-hidden className="text-destructive">
      *
    </span>
    <span className="sr-only">(required)</span>
  </>
);

function FormQuestion({
  owner,
  repo,
  field,
  value,
  error,
  onChange,
}: {
  owner: string;
  repo: string;
  field: Exclude<FormField, { type: "markdown" }>;
  value: string | string[] | undefined;
  error: string | undefined;
  onChange: (value: string | string[]) => void;
}) {
  const id = useId();
  const chosen = Array.isArray(value) ? value : [];
  const describedBy =
    [field.description && `${id}-about`, error && `${id}-error`].filter(Boolean).join(" ") ||
    undefined;
  const about = field.description && (
    <div id={`${id}-about`} className="-mt-1.5">
      <Prose owner={owner} repo={repo}>
        {field.description}
      </Prose>
    </div>
  );
  const problem = error && <FieldError id={`${id}-error`}>{error}</FieldError>;
  const toggle = (option: string, on: boolean) =>
    onChange(on ? [...chosen, option] : chosen.filter((o) => o !== option));

  if (field.type === "input" || field.type === "textarea") {
    const written = typeof value === "string" ? value : "";
    return (
      <Field data-invalid={!!error || undefined}>
        <FieldLabel htmlFor={id}>
          <span>
            {field.label} {field.required && <Required />}
          </span>
        </FieldLabel>
        {about}
        {field.type === "input" ? (
          <Input
            id={id}
            value={written}
            placeholder={field.placeholder}
            aria-required={field.required || undefined}
            aria-invalid={!!error || undefined}
            aria-describedby={describedBy}
            onChange={(e) => onChange(e.target.value)}
          />
        ) : field.render ? (
          // It ends up in a code block, so Markdown tools would only get in the way.
          <Textarea
            id={id}
            value={written}
            placeholder={field.placeholder}
            rows={6}
            spellCheck={false}
            aria-required={field.required || undefined}
            aria-invalid={!!error || undefined}
            aria-describedby={describedBy}
            onChange={(e) => onChange(e.target.value)}
            className="max-h-96 font-mono text-code"
          />
        ) : (
          <ComposeBox
            id={id}
            owner={owner}
            repo={repo}
            value={written}
            placeholder={field.placeholder}
            rows={5}
            invalid={!!error}
            describedBy={describedBy}
            onChange={onChange}
          />
        )}
        {problem}
      </Field>
    );
  }

  const legend = (
    <FieldLegend
      variant="label"
      id={`${id}-legend`}
      className={cn("mb-1.5", error && "text-destructive")}
    >
      {field.label} {field.required && <Required />}
    </FieldLegend>
  );
  if (field.type === "dropdown" && !field.multiple)
    return (
      <FieldSet className="gap-2">
        {legend}
        {about}
        <RadioGroup
          value={chosen[0] ?? ""}
          onValueChange={(option) => onChange([option])}
          aria-labelledby={`${id}-legend`}
          aria-describedby={describedBy}
          aria-invalid={!!error || undefined}
          className="gap-0.5"
        >
          {field.options.map((option, index) => (
            <label key={option} htmlFor={`${id}-${index}`} className={OPTION}>
              <RadioGroupItem
                id={`${id}-${index}`}
                value={option}
                className="mt-0.5"
                aria-invalid={!!error || undefined}
              />
              {option}
            </label>
          ))}
        </RadioGroup>
        {!field.required && chosen.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="w-fit rounded-sm text-caption text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-1 focus-visible:ring-ring"
          >
            Clear answer
          </button>
        )}
        {problem}
      </FieldSet>
    );

  const options =
    field.type === "dropdown"
      ? field.options.map((label) => ({ label, required: false }))
      : field.options;
  return (
    <FieldSet className="gap-2" aria-describedby={describedBy}>
      {legend}
      {about}
      <div className="flex flex-col gap-0.5">
        {options.map((option, index) => {
          const checked = chosen.includes(option.label);
          return (
            <label key={option.label} htmlFor={`${id}-${index}`} className={OPTION}>
              <Checkbox
                id={`${id}-${index}`}
                checked={checked}
                onCheckedChange={(on) => toggle(option.label, on === true)}
                aria-required={option.required || undefined}
                aria-invalid={
                  (!!error && !checked && (option.required || field.required)) || undefined
                }
                className="mt-0.5"
              />
              <span className="min-w-0 [&_p]:m-0">
                {field.type === "checkboxes" ? (
                  <span className="inline-block align-top">
                    <GithubMarkdown repoContext={{ owner, repo }}>{option.label}</GithubMarkdown>
                  </span>
                ) : (
                  option.label
                )}{" "}
                {option.required && <Required />}
              </span>
            </label>
          );
        })}
      </div>
      {problem}
    </FieldSet>
  );
}

const OPTION =
  "-mx-2 flex cursor-pointer items-start gap-2 rounded-md px-2 py-1 text-ui text-foreground hover:bg-muted";
