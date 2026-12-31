import { createFileRoute } from "@tanstack/react-router";
import { ReleasesPage } from "@/app/components/repo/ReleasesPage";
import { releasePagesQueryOptions } from "@/app/hooks/useRepoReleases";

export const Route = createFileRoute("/$owner/$repo/releases/")({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchInfiniteQuery(
      releasePagesQueryOptions(params.owner, params.repo),
    );
  },
  component: function RepoReleases() {
    const { owner, repo } = Route.useParams();
    return <ReleasesPage owner={owner} repo={repo} />;
  },
});
