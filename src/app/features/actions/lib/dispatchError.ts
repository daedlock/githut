import { describeError, errorStatus } from "@/app/lib/github/errors";

/** Why GitHub didn't start a workflow, and what to do about it. */
export function dispatchError(error: unknown, ref: string): string {
  const said = describeError(error);
  if (errorStatus(error) === 403 && /not accessible|admin rights|must have/i.test(said))
    return "Your account or its token isn't allowed to run workflows here. It needs write access to the repository.";
  if (/does not have '?workflow_dispatch'? trigger/i.test(said))
    return `The workflow on ${ref} can't be run by hand: it has no workflow_dispatch trigger there.`;
  if (/no ref found/i.test(said))
    return `${ref} doesn't exist any more. Choose another branch or tag.`;
  if (errorStatus(error) === 404)
    return "GitHub can't find this workflow, or your account can't run it. Running workflows needs write access.";
  return said;
}
