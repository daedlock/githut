import { Link } from "@tanstack/react-router";
import { Copy, FilePlus2, FolderGit2, Upload } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/app/components/PageState";
import { copyText } from "@/app/components/repo/downloads";
import { Button } from "@/app/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import type { Repo } from "@/app/hooks/useRepo";

/** A repository nothing has been pushed to: how to put the first files in. */
export function EmptyRepo({ repo }: { repo: Repo }) {
  const [protocol, setProtocol] = useState("https");
  const owner = repo.owner.login;
  const branch = repo.default_branch;
  const url =
    protocol === "ssh"
      ? `git@github.com:${repo.full_name}.git`
      : `https://github.com/${repo.full_name}.git`;

  if (!repo.permissions?.push)
    return (
      <EmptyState
        icon={FolderGit2}
        title="This repository is empty"
        description="Nothing has been pushed to it yet."
        className="py-16"
      />
    );

  return (
    <div className="flex min-w-0 flex-col gap-5 rounded-md border border-border p-4 @min-[560px]/pane:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-title font-medium">This repository is empty</h2>
        <p className="text-ui text-muted-foreground">Add the first files here, or from git.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link
            to="/$owner/$repo/edit"
            params={{ owner, repo: repo.name }}
            search={{ branch, action: "new" }}
          >
            <FilePlus2 data-icon="inline-start" />
            Create a file
          </Link>
        </Button>
        <Button asChild size="sm" variant="secondary">
          <Link
            to="/$owner/$repo/edit"
            params={{ owner, repo: repo.name }}
            search={{ branch, action: "upload" }}
          >
            <Upload data-icon="inline-start" />
            Upload files
          </Link>
        </Button>
      </div>
      <Tabs value={protocol} onValueChange={setProtocol}>
        <TabsList>
          <TabsTrigger value="https">HTTPS</TabsTrigger>
          <TabsTrigger value="ssh">SSH</TabsTrigger>
        </TabsList>
      </Tabs>
      <Commands
        title="Start a new repository"
        lines={[
          `echo "# ${repo.name}" >> README.md`,
          "git init",
          "git add README.md",
          'git commit -m "First commit"',
          `git branch -M ${branch}`,
          `git remote add origin ${url}`,
          `git push -u origin ${branch}`,
        ]}
      />
      <Commands
        title="Push one you already have"
        lines={[
          `git remote add origin ${url}`,
          `git branch -M ${branch}`,
          `git push -u origin ${branch}`,
        ]}
      />
    </div>
  );
}

function Commands({ title, lines }: { title: string; lines: string[] }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-ui font-medium">{title}</h3>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Copy commands: ${title}`}
          title="Copy commands"
          onClick={() => copyText(lines.join("\n"), "Commands")}
        >
          <Copy />
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-code">
        {lines.join("\n")}
      </pre>
    </section>
  );
}
