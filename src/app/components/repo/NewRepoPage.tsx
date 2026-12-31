import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/app/components/PageState";
import { OwnerPicker } from "@/app/components/repo/OwnerPicker";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { Checkbox } from "@/app/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { useMe } from "@/app/hooks/useMe";
import { useRepo } from "@/app/hooks/useRepo";
import { type NewRepoInput, repoNameProblem, useCreateRepo } from "@/app/hooks/useRepoFork";
import { useCanMutate } from "@/app/lib/connectivity";
import { getGitHubClient } from "@/app/lib/github/client";
import { describeError, errorStatus } from "@/app/lib/github/errors";

type Visibility = NewRepoInput["visibility"];

export function NewRepoPage({ owner: asked, template }: { owner?: string; template?: string }) {
  const [templateOwner = "", templateRepo = ""] = template?.split("/") ?? [];
  const source = useRepo(templateOwner, templateRepo);
  return (
    <Container className="flex max-w-[640px] flex-col gap-5 py-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-heading font-semibold">New repository</h1>
        {template && (
          <p className="text-ui text-muted-foreground">
            Starts with the files of{" "}
            <span className="font-mono text-caption break-all">{template}</span>.
          </p>
        )}
      </div>
      {template && source.isError ? (
        <ErrorState
          title={`Couldn't open ${template}`}
          error={source.error}
          onRetry={() => void source.refetch()}
          className="py-16"
        />
      ) : template && source.data && !source.data.is_template ? (
        <p className="text-ui">
          {template} isn't a template, so it can't be copied this way. You can fork it instead.
        </p>
      ) : (
        <NewRepoForm
          asked={asked}
          template={
            template ? { owner: templateOwner, repo: templateRepo, allBranches: false } : undefined
          }
        />
      )}
    </Container>
  );
}

function NewRepoForm({
  asked,
  template,
}: {
  asked?: string;
  template?: NonNullable<NewRepoInput["template"]>;
}) {
  const me = useMe();
  const navigate = useNavigate();
  const create = useCreateRepo();
  const { canMutate, reason } = useCanMutate();
  const [picked, setPicked] = useState(asked);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [readme, setReadme] = useState(true);
  const [allBranches, setAllBranches] = useState(false);
  const [gitignore, setGitignore] = useState("");
  const [license, setLicense] = useState("");

  const owner = picked ?? me.data?.login;
  const isOrg = !!owner && !!me.data && owner !== me.data.login;
  const org = useOrganizationPlan(isOrg ? owner : undefined);
  const enterprise = org.data === "enterprise";
  const chosen = visibility === "internal" && !enterprise ? "private" : visibility;
  const trimmed = name.trim();
  const problem = repoNameProblem(trimmed);
  const checked = useDebouncedValue(trimmed, 400);
  const taken = useNameTaken(owner, problem ? "" : checked);
  const isTaken = checked === trimmed && taken.data === true;
  const gitignores = useGitignores(!template);
  const licenses = useLicenses(!template);
  const badGitignore = !!gitignore && !!gitignores.data && !gitignores.data.includes(gitignore);
  const licenseKey = licenses.data?.find((l) => l.name === license)?.key;
  const badLicense = !!license && !!licenses.data && !licenseKey;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!owner || !trimmed || problem || isTaken || badGitignore || badLicense) return;
    if (create.isPending || !canMutate) return;
    create.mutate(
      {
        organization: isOrg ? owner : undefined,
        name: trimmed,
        description: description.trim(),
        visibility: chosen,
        autoInit: readme,
        gitignore: gitignore || undefined,
        license: licenseKey,
        template: template && { ...template, allBranches },
      },
      {
        onSuccess: (repo) => {
          toast.success(`Created ${repo.full_name}`);
          void navigate({
            to: "/$owner/$repo/code",
            params: { owner: repo.owner.login, repo: repo.name },
            replace: true,
          });
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-5">
      <FieldGroup>
        <Field>
          <FieldLabel>Owner</FieldLabel>
          <OwnerPicker value={owner} onChange={setPicked} />
        </Field>
        <Field data-invalid={!!problem || isTaken}>
          <FieldLabel htmlFor="new-repo-name">Name</FieldLabel>
          <Input
            id="new-repo-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={!!problem || isTaken}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
          />
          {problem ? (
            <FieldError>{problem}</FieldError>
          ) : (
            isTaken && (
              <FieldError>
                {owner}/{trimmed} already exists.
              </FieldError>
            )
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="new-repo-description">Description (optional)</FieldLabel>
          <Input
            id="new-repo-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={350}
            autoComplete="off"
          />
        </Field>
        <FieldSet>
          <FieldLegend variant="label">Who can see it</FieldLegend>
          <RadioGroup value={chosen} onValueChange={(next) => setVisibility(next as Visibility)}>
            <Choice
              value="private"
              title="Private"
              hint={isOrg ? "People the organization gives access" : "You and people you invite"}
            />
            {enterprise && (
              <Choice value="internal" title="Internal" hint="Everyone in the enterprise" />
            )}
            <Choice value="public" title="Public" hint="Everyone on the internet" />
          </RadioGroup>
        </FieldSet>
        {template ? (
          <Field orientation="horizontal">
            <Checkbox
              id="new-repo-branches"
              checked={allBranches}
              onCheckedChange={(next) => setAllBranches(next === true)}
            />
            <FieldLabel htmlFor="new-repo-branches">Copy every branch</FieldLabel>
          </Field>
        ) : (
          <>
            <Field orientation="horizontal">
              <Checkbox
                id="new-repo-readme"
                checked={readme}
                onCheckedChange={(next) => setReadme(next === true)}
              />
              <FieldContent>
                <FieldLabel htmlFor="new-repo-readme">Add a README</FieldLabel>
                <FieldDescription>
                  Leave this off, and the two below empty, to push a repository you already have.
                </FieldDescription>
              </FieldContent>
            </Field>
            <Field data-invalid={badGitignore}>
              <FieldLabel htmlFor="new-repo-gitignore">Ignore files for (optional)</FieldLabel>
              <Input
                id="new-repo-gitignore"
                list="gitignore-names"
                value={gitignore}
                onChange={(e) => setGitignore(e.target.value)}
                placeholder="Node, Python, Rust…"
                aria-invalid={badGitignore}
                autoComplete="off"
              />
              <datalist id="gitignore-names">
                {gitignores.data?.map((option) => (
                  <option key={option} value={option} />
                ))}
              </datalist>
              {badGitignore && <FieldError>GitHub has no template with this name.</FieldError>}
            </Field>
            <Field data-invalid={badLicense}>
              <FieldLabel htmlFor="new-repo-license">Licence (optional)</FieldLabel>
              <Input
                id="new-repo-license"
                list="license-names"
                value={license}
                onChange={(e) => setLicense(e.target.value)}
                placeholder="MIT License"
                aria-invalid={badLicense}
                autoComplete="off"
              />
              <datalist id="license-names">
                {licenses.data?.map((option) => (
                  <option key={option.key} value={option.name} />
                ))}
              </datalist>
              {badLicense && <FieldError>Choose a licence from the list.</FieldError>}
            </Field>
          </>
        )}
      </FieldGroup>
      {create.isError && <FieldError>{describeError(create.error)}</FieldError>}
      <Button
        type="submit"
        className="self-start"
        disabled={
          !owner ||
          !trimmed ||
          !!problem ||
          isTaken ||
          badGitignore ||
          badLicense ||
          create.isPending ||
          !canMutate
        }
        title={reason}
      >
        {create.isPending ? "Creating…" : "Create repository"}
      </Button>
    </form>
  );
}

function Choice({ value, title, hint }: { value: Visibility; title: string; hint: string }) {
  const id = `new-repo-${value}`;
  return (
    <label htmlFor={id} className="flex items-start gap-2 text-ui">
      <RadioGroupItem id={id} value={value} className="mt-0.5" />
      <span>
        {title}
        <span className="block text-caption text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

/** Whether you already have a repository by this name, as far as you can see. */
function useNameTaken(owner: string | undefined, name: string) {
  return useQuery({
    queryKey: ["repo-name-taken", owner, name],
    enabled: !!owner && !!name,
    staleTime: 10_000,
    gcTime: 60_000,
    queryFn: async ({ signal }) => {
      try {
        const res = await getGitHubClient().request("GET /repos/{owner}/{repo}", {
          owner: owner ?? "",
          repo: name,
          request: { signal },
        });
        // A renamed repository still answers to its old name, which is free to use.
        return res.data.full_name.toLowerCase() === `${owner}/${name}`.toLowerCase();
      } catch (error) {
        if (errorStatus(error) === 404) return false;
        throw error;
      }
    },
  });
}

/** Internal repositories exist only in enterprise organizations. */
function useOrganizationPlan(org: string | undefined) {
  return useQuery({
    queryKey: ["organization-plan", org],
    enabled: !!org,
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const res = await getGitHubClient().request("GET /orgs/{org}", { org: org ?? "" });
      return res.data.plan?.name ?? null;
    },
  });
}

function useGitignores(enabled: boolean) {
  return useQuery({
    queryKey: ["gitignore-templates"],
    enabled,
    staleTime: Infinity,
    queryFn: async () => (await getGitHubClient().request("GET /gitignore/templates")).data,
  });
}

function useLicenses(enabled: boolean) {
  return useQuery({
    queryKey: ["licenses"],
    enabled,
    staleTime: Infinity,
    queryFn: async () => {
      const res = await getGitHubClient().request("GET /licenses", { per_page: 100 });
      return res.data.map(({ key, name }) => ({ key, name }));
    },
  });
}
