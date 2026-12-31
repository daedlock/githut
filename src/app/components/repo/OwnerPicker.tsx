import { Check, ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/app/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { useMe } from "@/app/hooks/useMe";
import { useMyOrganizations } from "@/app/hooks/useRepoFork";
import { cn } from "@/app/lib/cn";

/** Your account and your organizations. */
export function OwnerPicker({
  value,
  onChange,
  exclude,
}: {
  value: string | undefined;
  onChange: (login: string) => void;
  exclude?: string;
}) {
  const [open, setOpen] = useState(false);
  const me = useMe();
  const orgs = useMyOrganizations();
  const owners = [...(me.data ? [me.data] : []), ...(orgs.data ?? [])].filter(
    (owner) => owner.login.toLowerCase() !== exclude?.toLowerCase(),
  );
  const current = owners.find((owner) => owner.login === value);

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className="justify-between" aria-label="Owner">
          {current ? (
            <span className="flex min-w-0 items-center gap-2">
              <Avatar login={current.login} avatarUrl={current.avatar_url} size="sm" />
              <span className="truncate">{current.login}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">Choose an owner</span>
          )}
          <ChevronsUpDown data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command>
          {owners.length > 6 && <CommandInput placeholder="Find an owner" className="text-ui" />}
          <CommandList className="max-h-75">
            <CommandEmpty>
              {orgs.isPending ? "Loading…" : "No other account to choose."}
            </CommandEmpty>
            <CommandGroup>
              {owners.map((owner) => (
                <CommandItem
                  key={owner.login}
                  value={owner.login}
                  onSelect={() => {
                    onChange(owner.login);
                    setOpen(false);
                  }}
                  className="h-8 gap-2 text-ui"
                >
                  <Avatar login={owner.login} avatarUrl={owner.avatar_url} size="sm" />
                  <span className="min-w-0 flex-1 truncate">{owner.login}</span>
                  <Check className={cn("shrink-0", owner.login !== value && "opacity-0")} />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
        {orgs.isError && (
          <p className="border-t border-border px-3 py-2 text-caption text-muted-foreground">
            Couldn't load your organizations.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
