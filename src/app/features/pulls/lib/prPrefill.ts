/** What GitHub would start a pull request with. */
export function prefillPr({
  messages,
  branch,
  template,
}: {
  messages: string[];
  branch: string;
  template: string;
}): { title: string; body: string } {
  const [only, ...others] = messages;
  if (only === undefined || others.length > 0) {
    const name = branch.replace(/[-_]+/g, " ").trim();
    return { title: name.charAt(0).toUpperCase() + name.slice(1), body: template };
  }
  const [title = "", ...rest] = only.split("\n");
  return {
    title: title.trim(),
    body: [rest.join("\n").trim(), template].filter(Boolean).join("\n\n"),
  };
}
